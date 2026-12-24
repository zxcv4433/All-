/**
 * Backup Service — نسخ واستعادة بيانات التاجر.
 *
 * كل تاجر ينسخ ويستعيد بياناته فقط:
 *  - المجموعات الخاصة (db.*) معزولة أصلاً على مستوى قاعدة البيانات لكل حساب.
 *  - المجموعات المشتركة تُقرأ وتُكتب مقيّدة بـ merchantId الخاص بالتاجر نفسه.
 *
 * الاستعادة "دمج" idempotent: تُكتب السجلات بنفس معرّفاتها الأصلية، فلا تتكرر
 * البيانات عند إعادة الاستعادة، ولا تُحذف أي سجلات موجودة.
 */

import { db } from '../lib/db'
import { storage } from '../lib/storage'
import { download } from '../lib/download'
import { isOnline } from './useNetwork'

export const BACKUP_FORMAT = 'tajirly-backup'
export const BACKUP_VERSION = 1

/** خريطة كل ما يُنسخ — نفس خصائص الكتابة الأصلية لكل مجموعة. */
export const BACKUP_SPEC = [
  { name: 'customers', label: 'العملاء', scope: 'private' },
  { name: 'debt_transactions', label: 'حركات الديون والمدفوعات', scope: 'private' },
  { name: 'ledger_activity', label: 'سجل النشاط', scope: 'private' },
  { name: 'waSettings', label: 'إعدادات WhatsApp AI', scope: 'private' },
  { name: 'waMessages', label: 'سجل رسائل واتساب', scope: 'private' },
  { name: 'aiActions', label: 'سجل قرارات الذكاء الاصطناعي', scope: 'private' },
  { name: 'shopProfile', label: 'بيانات المتجر والإعدادات', scope: 'shared', single: true },
  { name: 'products', label: 'المنتجات', scope: 'shared', opts: () => ({}) },
  { name: 'orders', label: 'الطلبات', scope: 'shared', opts: (m) => ({ groupId: 'key:orders', visibleTo: `user:${m}` }) },
  { name: 'leads', label: 'العملاء المحتملون', scope: 'shared', opts: (m) => ({ groupId: 'key:shop', visibleTo: `user:${m}` }) },
  { name: 'paymentLinks', label: 'روابط الدفع', scope: 'shared', opts: () => ({ groupId: 'key:paymentLinks', visibleTo: 'public' }) },
  { name: 'campaigns', label: 'الحملات', scope: 'shared', opts: () => ({}) },
  { name: 'campaign_entries', label: 'مشاركات الحملات', scope: 'shared', opts: (m) => ({ groupId: 'key:shop', visibleTo: `user:${m}` }) },
  { name: 'storeAssistant', label: 'إعدادات مساعد المتجر الذكي', scope: 'shared', single: true },
  { name: 'storeConversations', label: 'محادثات مساعد المتجر', scope: 'shared', opts: (m) => ({ groupId: 'key:shop', visibleTo: `user:${m}` }) },
]

const CHUNK = 500

function cleanRow(row) {
  const out = {}
  for (const [k, v] of Object.entries(row || {})) {
    if (k.startsWith('_')) continue // حقول النظام تُعاد من المنصة نفسها
    out[k] = v
  }
  return out
}

function chunks(arr) {
  const out = []
  for (let i = 0; i < arr.length; i += CHUNK) out.push(arr.slice(i, i + CHUNK))
  return out
}

function requireOnlineForBackup() {
  if (!isOnline()) {
    throw new Error('النسخ الاحتياطي والاستعادة يحتاجان اتصالاً بالإنترنت.')
  }
}

/* --------------------------------- إنشاء نسخة -------------------------------- */

/**
 * يقرأ كل بيانات التاجر ويبني كائن النسخة.
 * @param {string} merchantId
 * @param {(step:{label:string, done:number, total:number})=>void} [onProgress]
 */
export async function buildBackup(merchantId, onProgress) {
  requireOnlineForBackup()
  if (!merchantId) throw new Error('لا يمكن إنشاء نسخة قبل تسجيل الدخول.')

  const collections = {}
  const counts = {}
  const total = BACKUP_SPEC.length
  let done = 0

  for (const spec of BACKUP_SPEC) {
    onProgress?.({ label: spec.label, done, total })
    let rows = []
    try {
      if (spec.scope === 'private') {
        rows = await db.selectAll(spec.name)
      } else if (spec.single) {
        const one = await db.getShared(spec.name, merchantId)
        rows = one ? [{ ...one, id: merchantId }] : []
      } else {
        rows = await db.selectAllShared(spec.name, { merchantId })
      }
    } catch {
      rows = [] // مجموعة غير موجودة بعد لهذا التاجر
    }
    const clean = (rows || []).map(cleanRow)
    collections[spec.name] = clean
    counts[spec.name] = clean.length
    done += 1
    onProgress?.({ label: spec.label, done, total })
  }

  return {
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    app: 'Tajirly',
    merchantId,
    createdAt: new Date().toISOString(),
    counts,
    collections,
  }
}

/** عدد السجلات الكلي في نسخة. */
export function backupTotal(backup) {
  return Object.values(backup?.counts || {}).reduce((s, n) => s + (Number(n) || 0), 0)
}

function fileName(backup) {
  const d = new Date(backup.createdAt)
  const pad = (n) => String(n).padStart(2, '0')
  return `tajirly-backup-${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}.json`
}

/** ينشئ النسخة ويحفظها كملف على جهاز التاجر. يُرجع ملخصاً للنسخة. */
export async function exportBackupToDevice(merchantId, onProgress) {
  const backup = await buildBackup(merchantId, onProgress)
  const json = JSON.stringify(backup, null, 2)
  const blob = new Blob([json], { type: 'application/json' })
  const name = fileName(backup)
  const { url } = await storage.upload(blob, name)
  await download.saveFile(url, name)
  return { backup, url, name, size: blob.size }
}

/* -------------------------------- قراءة ملف نسخة ------------------------------- */

export function readBackupFile(file) {
  return new Promise((resolve, reject) => {
    if (!file) return reject(new Error('لم يتم اختيار ملف.'))
    if (file.size > 20 * 1024 * 1024) return reject(new Error('حجم الملف كبير جداً (الحد 20 ميجابايت).'))
    const reader = new FileReader()
    reader.onerror = () => reject(new Error('تعذّر قراءة الملف.'))
    reader.onload = () => {
      try {
        const data = JSON.parse(String(reader.result))
        resolve(validateBackup(data))
      } catch (e) {
        reject(new Error(e.message?.includes('JSON') ? 'الملف غير صالح — ليس ملف نسخة احتياطية من تاجرلي.' : e.message))
      }
    }
    reader.readAsText(file)
  })
}

export function validateBackup(data) {
  if (!data || data.format !== BACKUP_FORMAT) {
    throw new Error('هذا الملف ليس نسخة احتياطية من تاجرلي.')
  }
  if (Number(data.version) > BACKUP_VERSION) {
    throw new Error('هذه النسخة أُنشئت بإصدار أحدث من التطبيق — حدّث التطبيق ثم أعد المحاولة.')
  }
  if (!data.collections || typeof data.collections !== 'object') {
    throw new Error('ملف النسخة تالف أو ناقص.')
  }
  return data
}

/* ---------------------------------- الاستعادة --------------------------------- */

/**
 * يستعيد نسخة إلى حساب التاجر الحالي (دمج بنفس المعرّفات — بلا تكرار وبلا حذف).
 * يُرفض ملف يخص تاجراً آخر حفاظاً على عزل البيانات.
 */
export async function restoreBackup(backup, merchantId, onProgress) {
  requireOnlineForBackup()
  validateBackup(backup)
  if (!merchantId) throw new Error('سجّل الدخول أولاً.')
  if (backup.merchantId && backup.merchantId !== merchantId) {
    throw new Error('هذه النسخة تخص حساب تاجر آخر، ولا يمكن استعادتها في هذا الحساب.')
  }

  const results = []
  const total = BACKUP_SPEC.length
  let done = 0

  for (const spec of BACKUP_SPEC) {
    const rows = Array.isArray(backup.collections[spec.name]) ? backup.collections[spec.name] : []
    onProgress?.({ label: spec.label, done, total })
    let restored = 0
    let error = null
    try {
      if (rows.length === 0) {
        // لا شيء لاستعادته في هذه المجموعة
      } else if (spec.single) {
        const { id, ...rest } = rows[0]
        await db.upsertShared(spec.name, rest, merchantId)
        restored = 1
      } else if (spec.scope === 'private') {
        for (const part of chunks(rows.filter((r) => r.id))) {
          await db.insertMany(spec.name, part, { idField: 'id' })
          restored += part.length
        }
      } else {
        const opts = { idField: 'id', ...(spec.opts ? spec.opts(merchantId) : {}) }
        const scoped = rows.filter((r) => r.id).map((r) => ({ ...r, merchantId }))
        for (const part of chunks(scoped)) {
          await db.insertManyShared(spec.name, part, opts)
          restored += part.length
        }
      }
    } catch (e) {
      error = e?.message || 'تعذّرت الاستعادة'
    }
    results.push({ name: spec.name, label: spec.label, count: rows.length, restored, error })
    done += 1
    onProgress?.({ label: spec.label, done, total })
  }
  return results
}
