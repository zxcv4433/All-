// SubscriptionService — independent module for the manual license/subscription
// flow (License Key + admin-approved manual-transfer activation). Does NOT touch
// existing payments.checkout / merchantActivation gating — this is an additive,
// self-contained system living under Settings → "الاشتراك والتفعيل" (merchant)
// and "الاشتراكات والتراخيص" (owner). Backend (the shared db) is the single
// source of truth; nothing here is enforced client-side only.
import { db } from '../lib/db'
import { social } from '../lib/social'
import { auth } from '../lib/auth'

// One stable named audience for every collection this module writes to, so the
// app owner (server-enforced super-admin over all groups) can always review
// every merchant's license/request/log regardless of who created it.
export const LICENSE_GROUP = 'key:tajirly-licensing'

// The "key:<slug>" group above is auto-created lazily on its first write — and
// whoever's write creates it becomes its owner, which is often a merchant
// opening their settings before the app owner ever touches this module. Since
// several writes here are gated writableBy:'admins', the app owner must
// actually hold admin/owner on that group or every one of those writes is
// silently rejected server-side (looks like "nothing got saved"). Call this
// once before any admin-only write; cheap/no-op once already owner.
let _groupOwnershipClaimed = false
export async function ensureLicenseGroupAdmin() {
  if (_groupOwnershipClaimed) return
  try {
    const group = await social.getOrCreateGroup({ name: 'Tajirly Licensing', key: 'tajirly-licensing' })
    await social.joinGroup(group.id).catch(() => {})
    if (auth.isAppOwner()) {
      await social.claimGroupOwnership(group.id).catch(() => {})
    }
    _groupOwnershipClaimed = true
  } catch {
    // best-effort — if this fails the writes below will surface their own error
  }
}

// عملة الاشتراكات الافتراضية في تاجرلي (المالك يستقبل التحويلات بالريال السعودي).
export const SUBSCRIPTION_CURRENCY = 'ر.س'

// قنوات التحويل الجاهزة التي يضيفها المالك بضغطة واحدة ثم يكتب بياناته فيها.
export const TRANSFER_PRESETS = [
  { name: 'بنك الكريمي', instructions: 'حوّل المبلغ إلى الحساب أعلاه ثم أرسل رقم عملية التحويل.' },
  { name: 'جوالي', instructions: 'حوّل عبر محفظة جوالي إلى الرقم أعلاه ثم أرسل رقم العملية.' },
  { name: 'محفظة جيب', instructions: 'حوّل عبر محفظة جيب إلى الرقم أعلاه ثم أرسل رقم العملية.' },
  { name: 'بنك القطيبي', instructions: 'حوّل المبلغ إلى الحساب أعلاه ثم أرسل رقم عملية التحويل.' },
  { name: 'كاش', instructions: 'حوّل عبر محفظة كاش إلى الرقم أعلاه ثم أرسل رقم العملية.' },
  { name: 'شبكة تحويل أخرى', instructions: 'حوّل عبر أي شبكة صرافة أو حوالات ثم أرسل اسم الشبكة ورقم الحوالة.' },
]

export const REQUEST_STATUS = {
  PENDING: 'PENDING',
  PAYMENT_REPORTED: 'PAYMENT_REPORTED',
  APPROVED: 'APPROVED',
  REJECTED: 'REJECTED',
}

export const LICENSE_STATUS = { NONE: 'NONE', ACTIVE: 'ACTIVE', EXPIRED: 'EXPIRED' }

export const REQUEST_STATUS_LABELS = {
  PENDING: 'قيد الانتظار',
  PAYMENT_REPORTED: 'تم إبلاغ الدفع — قيد المراجعة',
  APPROVED: 'مُفعّل',
  REJECTED: 'مرفوض',
}

// ── PaymentProvider abstraction ──────────────────────────────────────────
// Today only manual bank/wallet transfer is wired. A future real gateway
// (Visa/Mastercard, recurring billing) plugs in as another object implementing
// the same shape, with zero changes to the request/approval flow above it.
export const ManualTransferProvider = {
  id: 'manual_transfer',
  name: 'تحويل يدوي',
  // إبلاغ التاجر عن التحويل يُكتب في سجل منفصل لا في الطلب نفسه، لأن سجل
  // الطلب مقفل على المالك وحده (writableBy: 'admins') حتى لا يستطيع أحد
  // تغيير حالة طلبه إلى «مُفعّل» من خارج الواجهة.
  async reportPayment(requestId, transfer) {
    return writePaymentReport(requestId, transfer)
  },
}

export const PAYMENT_REPORTS = 'payment_reports'

async function writePaymentReport(requestId, transfer) {
  if (!requestId) throw new Error('لا يوجد طلب مرتبط بالتحويل')
  return db.upsertShared(
    PAYMENT_REPORTS,
    {
      requestId,
      transferRef: transfer?.ref || '',
      transferMethod: transfer?.method || '',
      transferNote: transfer?.note || '',
      reportedAt: new Date().toISOString(),
    },
    `rep-${requestId}`,
    { groupId: LICENSE_GROUP, visibleTo: 'creator-and-admin' },
  )
}

/** يدمج إبلاغات التحويل مع الطلبات للعرض (الحالة المعروضة تُشتق ولا تُخزّن). */
async function withPaymentReports(requests) {
  const rows = requests || []
  if (!rows.length) return rows
  const reports = await db.selectShared(PAYMENT_REPORTS, {}, { limit: 1000 }).catch(() => [])
  const byRequest = new Map((reports || []).map((r) => [r.requestId, r]))
  return rows.map((r) => {
    const rep = byRequest.get(r.id)
    if (!rep) return r
    const pending = r.status === REQUEST_STATUS.PENDING || r.status === REQUEST_STATUS.PAYMENT_REPORTED
    return {
      ...r,
      transferRef: rep.transferRef || r.transferRef || '',
      transferMethod: rep.transferMethod || r.transferMethod || '',
      transferNote: rep.transferNote || r.transferNote || '',
      reportedAt: rep.reportedAt || r.reportedAt || null,
      status: pending ? REQUEST_STATUS.PAYMENT_REPORTED : r.status,
    }
  })
}

export function getActivePaymentProvider() {
  return ManualTransferProvider
}

// ── License key ───────────────────────────────────────────────────────────
function generateLicenseKeyRaw() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789' // no 0/O/1/I — avoids misreads
  const seg = () => Array.from({ length: 4 }, () => chars[Math.floor(Math.random() * chars.length)]).join('')
  return `TJR-${seg()}-${seg()}-${seg()}`
}

async function generateUniqueLicenseKey() {
  for (let i = 0; i < 6; i++) {
    const key = generateLicenseKeyRaw()
    const dup = await db.selectShared('licenses', { licenseKey: key }, { limit: 1 }).catch(() => [])
    if (!dup.length) return key
  }
  return generateLicenseKeyRaw() + '-' + Date.now().toString(36).toUpperCase()
}

/** Creates the merchant's license the first time it's needed (idempotent). */
export async function ensureLicense(merchantId) {
  if (!merchantId) return null
  const existing = await db.getShared('licenses', merchantId).catch(() => null)
  if (existing) return existing
  const licenseKey = await generateUniqueLicenseKey()
  const license = {
    merchantId,
    licenseKey,
    status: LICENSE_STATUS.NONE,
    createdAt: new Date().toISOString(),
  }
  await db.insertShared('licenses', license, merchantId, {
    groupId: LICENSE_GROUP,
    visibleTo: 'creator-and-admin',
    writableBy: 'admins',
  })
  return license
}

export async function getLicense(merchantId) {
  if (!merchantId) return null
  return db.getShared('licenses', merchantId).catch(() => null)
}

export async function getSubscription(merchantId) {
  if (!merchantId) return null
  return db.getShared('subscriptions', merchantId).catch(() => null)
}

/** Days remaining until endDate, floored at 0. */
export function daysRemaining(endDate) {
  if (!endDate) return 0
  const ms = new Date(endDate).getTime() - Date.now()
  return Math.max(0, Math.ceil(ms / 86400000))
}

/** Derives the effective status from the stored subscription, without needing
 *  a background job to flip ACTIVE→EXPIRED — the merchant has no write access
 *  to this field anyway (writableBy: 'admins'). */
export function effectiveStatus(subscription) {
  if (!subscription) return LICENSE_STATUS.NONE
  if (subscription.status === LICENSE_STATUS.ACTIVE && daysRemaining(subscription.endDate) <= 0) {
    return LICENSE_STATUS.EXPIRED
  }
  return subscription.status || LICENSE_STATUS.NONE
}

/** يدمج سجل الاشتراك (يكتبه المالك) مع نسخة الحالة المرآة داخل سجل الرخصة
 *  (يقرأها التاجر دائماً) ويستخرج الحالة الفعلية + تاريخ الانتهاء.
 *  السجلات القديمة التي فُعّلت قبل حفظ تاريخ الانتهاء تبقى نشطة كما هي. */
export function resolveSubscriptionState(subscription, license) {
  const source = subscription?.endDate ? subscription : (license?.endDate ? license : null)
  if (source) {
    const expired = new Date(source.endDate).getTime() <= Date.now()
    return {
      status: expired ? LICENSE_STATUS.EXPIRED : LICENSE_STATUS.ACTIVE,
      startDate: source.startDate || null,
      endDate: source.endDate,
      planName: source.planName || null,
      planId: source.planId || null,
      legacy: false,
    }
  }
  // لا يوجد تاريخ انتهاء محفوظ: اشتراك قديم — لا يُقفل على صاحبه.
  if (license?.status === LICENSE_STATUS.ACTIVE || subscription?.status === LICENSE_STATUS.ACTIVE) {
    return { status: LICENSE_STATUS.ACTIVE, startDate: subscription?.startDate || null, endDate: null, planName: subscription?.planName || license?.planName || null, planId: null, legacy: true }
  }
  return { status: LICENSE_STATUS.NONE, startDate: null, endDate: null, planName: null, planId: null, legacy: false }
}

/** حالة اشتراك تاجر واحد كما يراها هو (تُستخدم في بوابة الدخول). */
export async function getMerchantSubscriptionState(merchantId) {
  if (!merchantId) return resolveSubscriptionState(null, null)
  const [sub, lic] = await Promise.all([getSubscription(merchantId), getLicense(merchantId)])
  return resolveSubscriptionState(sub, lic)
}

// ── Plans (reuses the existing shared "plans" collection — read only here) ──

/** باقات لم تعد معروضة للتجار (بقيت في قاعدة البيانات ولم تُحذف). */
export const HIDDEN_PLAN_IDS = ['growth']

/** باقة مجانية = سعرها صفر. تُمنح مرة واحدة فقط لكل تاجر. */
export function isFreePlan(plan) {
  return !(parseFloat(plan?.price) > 0)
}

export function visiblePlans(rows) {
  return (rows || [])
    .filter((p) => (p.status || 'active') !== 'inactive')
    .filter((p) => !HIDDEN_PLAN_IDS.includes(p.id))
}

export async function listPlans() {
  const rows = await db.selectShared('plans', {}, { order: 'createdAt' }).catch(() => [])
  return visiblePlans(rows)
}

// ── Payment methods (owner-managed transfer instructions) ──────────────────
export async function listPaymentMethods() {
  const rows = await db.selectShared('payment_methods', {}, { order: 'createdAt' }).catch(() => [])
  return (rows || []).filter((m) => (m.status || 'active') !== 'inactive')
}

export async function listAllPaymentMethods() {
  return db.selectShared('payment_methods', {}, { order: 'createdAt' }).catch(() => [])
}

export async function savePaymentMethod(data, id) {
  await ensureLicenseGroupAdmin()
  const docId =
    id ||
    data?.id ||
    `pm-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
  return db.upsertShared('payment_methods', { ...data, id: docId }, docId, {
    groupId: LICENSE_GROUP,
    visibleTo: 'public',
    writableBy: 'admins',
  })
}

export async function deletePaymentMethod(id) {
  await ensureLicenseGroupAdmin()
  return db.deleteShared('payment_methods', id)
}

// ── بيانات تواصل المالك (رقم واتساب يظهر للتجار مع بيانات التحويل) ─────────
export const SUPPORT_CONTACT_ID = 'owner'

/** رقم المالك وبيانات التواصل — يقرأه كل التجار (public) ويكتبه المالك وحده. */
export async function getSupportContact() {
  return db.getShared('support_contact', SUPPORT_CONTACT_ID).catch(() => null)
}

export async function saveSupportContact(data) {
  await ensureLicenseGroupAdmin()
  return db.upsertShared(
    'support_contact',
    { ...data, id: SUPPORT_CONTACT_ID, updatedAt: new Date().toISOString() },
    SUPPORT_CONTACT_ID,
    { groupId: LICENSE_GROUP, visibleTo: 'public', writableBy: 'admins' },
  )
}

/** يُرجع رقم الهاتف بصيغة صالحة لرابط واتساب (أرقام فقط). */
export function whatsappDigits(phone) {
  return String(phone || '').replace(/[^\d]/g, '')
}

// ── Subscription requests (merchant creates + self-reports; owner approves) ─

/** اسم التاجر كما يظهر للمالك: اسم المتجر إن وُجد، وإلا اسم الحساب أو بريده. */
async function merchantIdentity(merchantId) {
  const user = auth.getCurrentUser()
  let shopName = ''
  try {
    const profile = await db.getShared('shopProfile', merchantId)
    shopName = profile?.shopName || profile?.name || ''
  } catch { /* بلا ملف متجر بعد */ }
  return {
    merchantName: user?.displayName || shopName || '',
    merchantEmail: user?.email || '',
    shopName,
  }
}

export async function createSubscriptionRequest({ merchantId, licenseKey, plan, transfer }) {
  const identity = await merchantIdentity(merchantId)
  const payload = {
    merchantId,
    ...identity,
    licenseKey,
    planId: plan.id,
    planName: plan.name,
    amount: plan.price,
    currency: plan.currency || SUBSCRIPTION_CURRENCY,
    durationDays: parseInt(plan.durationDays, 10) || 30,
    // الحالة يملكها المالك وحده: تُنشأ دائماً «قيد الانتظار» ثم لا يغيّرها إلا هو.
    status: REQUEST_STATUS.PENDING,
    createdAt: new Date().toISOString(),
  }
  const created = await db.insertShared('subscription_requests', payload, undefined, {
    groupId: LICENSE_GROUP,
    visibleTo: 'creator-and-admin',
    writableBy: 'admins',
  })
  const requestId = created?.id || created
  if (transfer && transfer.ref) {
    await writePaymentReport(requestId, transfer).catch(() => {})
  }
  return created
}

/** Merchant confirms they've made the transfer — does NOT activate anything by
 *  itself, only flags the request for the owner's manual review. */
export async function reportPayment(requestId, transfer) {
  return getActivePaymentProvider().reportPayment(requestId, transfer)
}

/** A merchant's own requests (server already scopes this to their rows). */
export async function listMyRequests() {
  const rows = await db.selectShared('subscription_requests', {}, { order: '-createdAt' }).catch(() => [])
  return withPaymentReports(rows)
}

// ── Owner/admin actions ─────────────────────────────────────────────────────
export async function listAllRequests() {
  const rows = await db.selectShared('subscription_requests', {}, { order: '-createdAt' }).catch(() => [])
  return withPaymentReports(rows)
}

async function writeAuditLog(entry) {
  return db.insertShared(
    'audit_logs',
    { ...entry, createdAt: new Date().toISOString() },
    undefined,
    { groupId: LICENSE_GROUP, visibleTo: 'creator-and-admin' },
  )
}

/** Owner confirms payment + activates: PAID, subscription ACTIVE, license
 *  ACTIVE, renewals ADD the new duration to the current end date instead of
 *  replacing it. Logs the action. */
export async function approveRequest(request) {
  await ensureLicenseGroupAdmin()
  const now = new Date()
  const existingSub = await getSubscription(request.merchantId)
  const stillActive = existingSub && existingSub.status === LICENSE_STATUS.ACTIVE && daysRemaining(existingSub.endDate) > 0
  const base = stillActive ? new Date(existingSub.endDate) : now
  const endDate = new Date(base.getTime() + (parseInt(request.durationDays, 10) || 30) * 86400000)
  const startDate = stillActive ? existingSub.startDate : now.toISOString()

  await db.upsertShared(
    'subscriptions',
    {
      merchantId: request.merchantId,
      planId: request.planId,
      planName: request.planName,
      status: LICENSE_STATUS.ACTIVE,
      startDate,
      endDate: endDate.toISOString(),
    },
    request.merchantId,
    // 'user:<merchantId>' حتى يقرأ التاجر اشتراكه هو (والمالك يرى الجميع كمشرف)،
    // بينما تبقى الكتابة للمالك وحده فلا يستطيع أحد تمديد اشتراكه بنفسه.
    { groupId: LICENSE_GROUP, visibleTo: `user:${request.merchantId}`, writableBy: 'admins' },
  )

  // نسخة مرآة داخل سجل الرخصة (وهو سجل يملكه التاجر ويقرأه دائماً) — عليها
  // تعتمد بوابة الدخول في احتساب انتهاء الاشتراك.
  await db.updateShared('licenses', request.merchantId, {
    status: LICENSE_STATUS.ACTIVE,
    planId: request.planId,
    planName: request.planName,
    startDate,
    endDate: endDate.toISOString(),
    durationDays: parseInt(request.durationDays, 10) || 30,
    activatedAt: now.toISOString(),
  })

  await db.updateShared('subscription_requests', request.id, {
    status: REQUEST_STATUS.APPROVED,
    reviewedAt: now.toISOString(),
  })

  await writeAuditLog({
    action: 'ACTIVATE',
    merchantId: request.merchantId,
    requestId: request.id,
    planName: request.planName,
    amount: request.amount,
    durationDays: request.durationDays,
    newEndDate: endDate.toISOString(),
  })

  return { endDate: endDate.toISOString() }
}

export async function rejectRequest(request, reason) {
  await ensureLicenseGroupAdmin()
  const now = new Date()
  await db.updateShared('subscription_requests', request.id, {
    status: REQUEST_STATUS.REJECTED,
    reviewedAt: now.toISOString(),
    rejectReason: reason || '',
  })
  await writeAuditLog({
    action: 'REJECT',
    merchantId: request.merchantId,
    requestId: request.id,
    planName: request.planName,
    reason: reason || '',
  })
}

// ── إدارة اشتراكات التجار مباشرة من لوحة المالك (إضافة/تعديل/إلغاء) ─────────

/** كل سجلات الاشتراكات — يعيدها الخادم كاملة لمالك التطبيق فقط. */
export async function listAllSubscriptions() {
  return db.selectShared('subscriptions', {}, { limit: 1000 }).catch(() => [])
}

/** كل سجلات الرخص — تُستخدم لعرض مفتاح الرخصة بجانب كل تاجر. */
export async function listAllLicenses() {
  return db.selectShared('licenses', {}, { limit: 1000 }).catch(() => [])
}

/** يكتب/يعدّل اشتراك تاجر بتواريخ محدّدة من المالك. startDate/endDate نصوص ISO. */
export async function setMerchantSubscription({ merchantId, planId, planName, startDate, endDate, mode }) {
  if (!merchantId) throw new Error('لا يوجد معرّف تاجر')
  await ensureLicenseGroupAdmin()
  const start = startDate || new Date().toISOString()
  const end = endDate
  if (!end) throw new Error('تاريخ الانتهاء مطلوب')
  const expired = new Date(end).getTime() <= Date.now()
  const status = expired ? LICENSE_STATUS.EXPIRED : LICENSE_STATUS.ACTIVE

  await db.upsertShared(
    'subscriptions',
    { merchantId, planId: planId || null, planName: planName || '', status, startDate: start, endDate: end },
    merchantId,
    { groupId: LICENSE_GROUP, visibleTo: `user:${merchantId}`, writableBy: 'admins' },
  )

  // نسخة مرآة داخل سجل الرخصة (بوابة الدخول تقرأ منها).
  const existingLicense = await getLicense(merchantId)
  const licenseKey = existingLicense?.licenseKey || (await generateUniqueLicenseKey())
  await db.upsertShared(
    'licenses',
    {
      merchantId,
      licenseKey,
      status,
      planId: planId || null,
      planName: planName || '',
      startDate: start,
      endDate: end,
      activatedAt: new Date().toISOString(),
    },
    merchantId,
    { groupId: LICENSE_GROUP, visibleTo: 'creator-and-admin', writableBy: 'admins' },
  )

  await writeAuditLog({
    action: mode === 'EDIT' ? 'EDIT' : 'ACTIVATE',
    merchantId,
    planName: planName || '',
    newEndDate: end,
  })

  return { status, startDate: start, endDate: end }
}

/** إلغاء اشتراك تاجر فوراً: ينتهي الآن فتُقفل لوحته حتى يجدّد. لا يُحذف أي سجل. */
export async function cancelMerchantSubscription(merchantId, reason) {
  if (!merchantId) throw new Error('لا يوجد معرّف تاجر')
  await ensureLicenseGroupAdmin()
  const now = new Date().toISOString()
  const sub = await getSubscription(merchantId)
  await db.upsertShared(
    'subscriptions',
    {
      merchantId,
      planId: sub?.planId || null,
      planName: sub?.planName || '',
      status: LICENSE_STATUS.EXPIRED,
      startDate: sub?.startDate || now,
      endDate: now,
      cancelledAt: now,
    },
    merchantId,
    { groupId: LICENSE_GROUP, visibleTo: `user:${merchantId}`, writableBy: 'admins' },
  )
  const existingLicense = await getLicense(merchantId)
  const licenseKey = existingLicense?.licenseKey || (await generateUniqueLicenseKey())
  await db.upsertShared(
    'licenses',
    { merchantId, licenseKey, status: LICENSE_STATUS.EXPIRED, endDate: now, cancelledAt: now },
    merchantId,
    { groupId: LICENSE_GROUP, visibleTo: 'creator-and-admin', writableBy: 'admins' },
  )
  await writeAuditLog({
    action: 'CANCEL',
    merchantId,
    planName: sub?.planName || '',
    newEndDate: now,
    reason: reason || '',
  })
}

export async function listAuditLogs() {
  return db.selectShared('audit_logs', {}, { order: '-createdAt', limit: 200 }).catch(() => [])
}
