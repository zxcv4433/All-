/**
 * Ledger Service — طبقة الأعمال الكاملة لإدارة العملاء والديون.
 *
 * كل البيانات هنا خاصة بحساب التاجر نفسه (db.* غير المشتركة)، أي أن العزل بين
 * التجار مضمون من قاعدة البيانات نفسها ولا يعتمد على تصفية في الواجهة.
 *
 * المجموعات المستخدمة:
 *   customers          — بطاقة العميل + رصيده المحسوب
 *   debt_transactions  — دفتر الحركات (مصدر الحقيقة للرصيد)
 *   ledger_activity    — سجل النشاط (من فعل ماذا ومتى)
 */

import { db } from '../lib/db'
import { auth } from '../lib/auth'
import { outbox } from '../lib/outbox'
import { isOnline } from './useNetwork'

export const TX_TYPES = {
  charge: { label: 'دين', sign: 1, color: 'secondary' },
  opening: { label: 'رصيد افتتاحي', sign: 1, color: 'secondary' },
  payment: { label: 'دفعة (واصل)', sign: -1, color: 'primary' },
  return: { label: 'مرتجع', sign: -1, color: 'primary' },
  discount: { label: 'خصم', sign: -1, color: 'primary' },
}

export const CUSTOMER_CATEGORIES = [
  { id: 'retail', label: 'تجزئة' },
  { id: 'wholesale', label: 'جملة' },
]

export function txLabel(type) {
  return TX_TYPES[type]?.label || 'حركة'
}

export function txSign(type) {
  return TX_TYPES[type]?.sign ?? 1
}

/** المبلغ الموقّع للحركة (موجب = يزيد الدين). */
export function signedAmount(t) {
  return txSign(t.type) * Number(t.amount || 0)
}

/* ------------------------- العمل دون اتصال (Offline) ------------------------ */

/**
 * الإضافات الجديدة (عميل، حركة، سجل نشاط) تُكتب عبر الطابور المحلي: تُحفظ فوراً
 * على الجهاز وتُزامن تلقائياً — ومرة واحدة فقط — عند عودة الاتصال.
 * أما التعديل والحذف والاسترجاع فتتطلب اتصالاً (لا يمكن تنفيذها محلياً بأمان).
 */
export function requireOnline(label = 'هذه العملية') {
  if (!isOnline()) {
    throw new Error(`${label} تحتاج اتصالاً بالإنترنت. الإضافات الجديدة فقط هي التي تُحفظ محلياً وتُزامن تلقائياً.`)
  }
}

const RECOMPUTE_KEY = 'tajirly_pending_recompute_v1'

function readRecomputeSet() {
  try {
    const raw = window.localStorage.getItem(RECOMPUTE_KEY)
    const arr = raw ? JSON.parse(raw) : []
    return Array.isArray(arr) ? arr : []
  } catch { return [] }
}

function markForRecompute(customerId) {
  if (!customerId) return
  try {
    const set = new Set(readRecomputeSet())
    set.add(customerId)
    window.localStorage.setItem(RECOMPUTE_KEY, JSON.stringify([...set]))
  } catch { /* التخزين المحلي اختياري هنا */ }
}

function clearRecompute(customerId) {
  try {
    const rest = readRecomputeSet().filter((x) => x !== customerId)
    window.localStorage.setItem(RECOMPUTE_KEY, JSON.stringify(rest))
  } catch { /* تجاهل */ }
}

/** إعادة احتساب أرصدة العملاء الذين سُجّلت لهم حركات أثناء انقطاع الاتصال. */
export async function reconcileBalances() {
  if (!isOnline()) return
  for (const id of readRecomputeSet()) {
    try {
      await recomputeBalance(id)
      clearRecompute(id)
    } catch { /* تبقى معلّقة لمحاولة لاحقة */ }
  }
}

/** أثر الحركات غير المزامنة على أرصدة العملاء (لعرض رصيد صحيح فوراً). */
export function pendingBalanceDeltas() {
  const map = {}
  try {
    for (const t of outbox.pending('debt_transactions', { shared: false })) {
      if (t.deleted) continue
      map[t.customerId] = (map[t.customerId] || 0) + signedAmount(t)
    }
  } catch { /* تجاهل */ }
  return map
}

if (typeof window !== 'undefined') {
  let lastSeenSync = 0
  outbox.subscribe((s) => {
    if (s.lastSyncAt && s.lastSyncAt !== lastSeenSync && s.pending === 0) {
      lastSeenSync = s.lastSyncAt
      reconcileBalances().catch(() => {})
    }
  })
  window.addEventListener('online', () => { reconcileBalances().catch(() => {}) })
}

function currentUserName() {
  const u = auth.getCurrentUser()
  return u?.name || u?.email || 'التاجر'
}

/* ---------------------------------- التحقق --------------------------------- */

export function validatePhone(phone) {
  if (!phone) return null // اختياري
  const clean = String(phone).replace(/[\s-]/g, '')
  if (!/^\+?\d{7,15}$/.test(clean)) return 'رقم الهاتف غير صحيح (7–15 رقماً، ويمكن أن يبدأ بـ +)'
  return null
}

export function validateAmount(amount) {
  const n = Number(amount)
  if (!amount && amount !== 0) return 'المبلغ مطلوب'
  if (Number.isNaN(n)) return 'المبلغ يجب أن يكون رقماً'
  if (n <= 0) return 'المبلغ يجب أن يكون أكبر من صفر'
  return null
}

export function validateCustomer(data, allCustomers = [], ignoreId = null) {
  if (!data.name || !data.name.trim()) return 'اسم العميل مطلوب'
  const phoneErr = validatePhone(data.phone)
  if (phoneErr) return phoneErr
  if (data.phone) {
    const clean = String(data.phone).replace(/[\s-]/g, '')
    const dup = allCustomers.find(
      (c) => c.id !== ignoreId && c.phone && String(c.phone).replace(/[\s-]/g, '') === clean,
    )
    if (dup) return `يوجد عميل بنفس الرقم: ${dup.name}`
  }
  return null
}

/* --------------------------------- الحسابات -------------------------------- */

/** ملخص كامل من حركات عميل واحد (تُهمل الحركات المحذوفة). */
export function summarize(transactions = []) {
  const live = transactions.filter((t) => !t.deleted)
  let totalDebt = 0, totalPaid = 0, totalReturns = 0, totalDiscounts = 0, opening = 0
  for (const t of live) {
    const amt = Number(t.amount || 0)
    if (t.type === 'charge') totalDebt += amt
    else if (t.type === 'opening') opening += amt
    else if (t.type === 'payment') totalPaid += amt
    else if (t.type === 'return') totalReturns += amt
    else if (t.type === 'discount') totalDiscounts += amt
  }
  const balance = totalDebt + opening - totalPaid - totalReturns - totalDiscounts
  const sortedDesc = [...live].sort((a, b) => new Date(b.date) - new Date(a.date))
  const lastPayment = sortedDesc.find((t) => t.type === 'payment') || null
  const avg = live.length ? live.reduce((s, t) => s + Number(t.amount || 0), 0) / live.length : 0
  return {
    totalDebt: totalDebt + opening,
    totalPaid,
    totalReturns,
    totalDiscounts,
    opening,
    balance: Math.round(balance * 100) / 100,
    count: live.length,
    lastTxn: sortedDesc[0] || null,
    lastPayment,
    avg: Math.round(avg * 100) / 100,
  }
}

/** ترتيب زمني تصاعدي مع رصيد جارٍ بعد كل حركة (لكشف الحساب). */
export function buildLedger(transactions = []) {
  const live = transactions
    .filter((t) => !t.deleted)
    .sort((a, b) => new Date(a.date) - new Date(b.date))
  let running = 0
  return live.map((t) => {
    const s = signedAmount(t)
    running += s
    return {
      ...t,
      debit: s > 0 ? Math.abs(s) : 0,
      credit: s < 0 ? Math.abs(s) : 0,
      runningBalance: Math.round(running * 100) / 100,
    }
  })
}

/** يعيد حساب رصيد العميل من دفتر حركاته ويحدّث بطاقته. مصدر الحقيقة = الحركات. */
export async function recomputeBalance(customerId) {
  const txns = await db.selectAll('debt_transactions', { customerId })
  const s = summarize(txns)
  await db.update('customers', customerId, {
    balance: s.balance,
    totalDebt: s.totalDebt,
    totalPaid: s.totalPaid,
    txnCount: s.count,
    lastTxnAt: s.lastTxn?.date || null,
    lastPaymentAt: s.lastPayment?.date || null,
  })
  return s
}

/* -------------------------------- سجل النشاط ------------------------------- */

export async function logActivity(action, details, customerId = null) {
  try {
    await outbox.insert('ledger_activity', {
      action,
      details,
      customerId,
      user: currentUserName(),
      at: new Date().toISOString(),
    })
  } catch { /* السجل مساعد ولا يوقف العملية الأساسية */ }
}

/* --------------------------------- العملاء --------------------------------- */

export async function createCustomer(data) {
  const now = new Date().toISOString()
  const customer = await outbox.insert('customers', {
    name: data.name.trim(),
    phone: (data.phone || '').trim(),
    address: (data.address || '').trim(),
    email: (data.email || '').trim(),
    category: data.category || 'retail',
    notes: (data.notes || '').trim(),
    status: data.status || 'active',
    archived: false,
    balance: 0,
    totalDebt: 0,
    totalPaid: 0,
    txnCount: 0,
    createdAt: now,
  })
  await logActivity('إضافة عميل', `تمت إضافة العميل ${customer.name}`, customer.id)
  if (data.openingBalance && Number(data.openingBalance) > 0) {
    await addTransaction(customer, {
      type: 'opening',
      amount: Number(data.openingBalance),
      note: 'رصيد افتتاحي',
    })
  }
  return customer
}

export async function updateCustomer(id, patch, prevName = '') {
  requireOnline('تعديل بيانات العميل')
  await db.update('customers', id, patch)
  await logActivity('تعديل عميل', `تم تعديل بيانات ${patch.name || prevName}`, id)
}

export async function setArchived(customer, archived) {
  requireOnline(archived ? 'أرشفة العميل' : 'استعادة العميل')
  await db.update('customers', customer.id, { archived })
  await logActivity(archived ? 'أرشفة عميل' : 'استعادة عميل', `${customer.name}`, customer.id)
}

export async function setStatus(customer, status) {
  requireOnline('تغيير حالة العميل')
  await db.update('customers', customer.id, { status })
  await logActivity('تغيير حالة عميل', `${customer.name} → ${status === 'active' ? 'نشط' : 'متوقف'}`, customer.id)
}

/** حذف نهائي — يُستدعى فقط بعد تأكيد صريح من التاجر. */
export async function removeCustomer(customer) {
  requireOnline('حذف العميل')
  await db.delete('customers', customer.id)
  await logActivity('حذف عميل', `تم حذف العميل ${customer.name}`, customer.id)
}

/* --------------------------------- الحركات --------------------------------- */

export async function addTransaction(customer, { type, amount, note, date }) {
  const err = validateAmount(amount)
  if (err) throw new Error(err)
  if (!TX_TYPES[type]) throw new Error('نوع العملية غير صحيح')
  const before = Number(customer.balance || 0)
  const after = Math.round((before + txSign(type) * Number(amount)) * 100) / 100
  const txn = await outbox.insert('debt_transactions', {
    customerId: customer.id,
    customerName: customer.name,
    type,
    amount: Number(amount),
    note: (note || '').trim(),
    date: date || new Date().toISOString(),
    user: currentUserName(),
    balanceBefore: before,
    balanceAfter: after,
    deleted: false,
    createdAt: new Date().toISOString(),
  })
  let s = null
  if (isOnline()) {
    try { s = await recomputeBalance(customer.id) }
    catch { markForRecompute(customer.id) }
  } else {
    markForRecompute(customer.id)
  }
  await logActivity(`إضافة ${txLabel(type)}`, `${customer.name}: ${amount}`, customer.id)
  return { txn, summary: s }
}

export async function editTransaction(txn, patch) {
  requireOnline('تعديل العملية')
  if (patch.amount != null) {
    const err = validateAmount(patch.amount)
    if (err) throw new Error(err)
  }
  await db.update('debt_transactions', txn.id, {
    ...patch,
    amount: patch.amount != null ? Number(patch.amount) : txn.amount,
    editedAt: new Date().toISOString(),
    editedBy: currentUserName(),
  })
  const s = await recomputeBalance(txn.customerId)
  await logActivity('تعديل عملية', `${txn.customerName || ''}: ${txLabel(patch.type || txn.type)} ${patch.amount ?? txn.amount}`, txn.customerId)
  return s
}

/** حذف مرن — الحركة تبقى محفوظة ويمكن استرجاعها. */
export async function softDeleteTransaction(txn) {
  requireOnline('حذف العملية')
  await db.update('debt_transactions', txn.id, {
    deleted: true,
    deletedAt: new Date().toISOString(),
    deletedBy: currentUserName(),
  })
  const s = await recomputeBalance(txn.customerId)
  await logActivity('حذف عملية', `${txLabel(txn.type)} ${txn.amount}`, txn.customerId)
  return s
}

export async function restoreTransaction(txn) {
  requireOnline('استرجاع العملية')
  await db.update('debt_transactions', txn.id, { deleted: false, restoredAt: new Date().toISOString() })
  const s = await recomputeBalance(txn.customerId)
  await logActivity('استرجاع عملية', `${txLabel(txn.type)} ${txn.amount}`, txn.customerId)
  return s
}
