import { useEffect, useState, useCallback } from 'react'
import { auth } from '../lib/auth'
import { payments } from '../lib/payments'
import { db } from '../lib/db'
import { getMerchantSubscriptionState, LICENSE_STATUS } from './subscriptionService'
import { addDays } from '../dates'

// Multi-tenant access control: this app serves MANY merchants, not just the app
// owner. The owner always has full free access. Any other signed-in account must
// hold a currently-VALID subscription before it can use the merchant dashboard —
// the manual license activated by the owner, an online paid subscription, or a
// free-plan activation that hasn't expired. Each merchant's own user id is their
// tenant id — used to scope every shared collection so merchants never see each
// other's data.
//
// The access check is resolved ONCE per session in a shared module-level store:
// the hook is mounted by almost every screen, so a per-instance fetch would fire
// the same 4 reads on every navigation and burn the read limit.

const EMPTY = {
  isOwner: false, hasSub: false, freeActivated: false, freeExpiresAt: null, freeUsed: false,
  subPlanId: null, licenseState: null, checked: true,
}

let cache = { userId: null, data: null, at: 0 }
let inflight = null
const listeners = new Set()
const FRESH_MS = 300000 // 5 دقائق — يمنع إعادة التحقق مع كل انتقال بين الشاشات

function notify() { listeners.forEach((fn) => fn()) }

async function computeState(userId) {
  const owner = auth.isAppOwner()
  if (owner) return { ...EMPTY, isOwner: true }

  const out = { ...EMPTY }
  try {
    const ent = await payments.getEntitlements()
    const live = (ent.subscriptions || []).filter((s) => s.status === 'active' || s.status === 'past_due')
    out.hasSub = live.length > 0
    out.subPlanId = live[0]?.sku?.replace(/^plan-/, '') || null
  } catch { out.hasSub = false }

  try {
    const act = await db.get('merchantActivation', 'status')
    // تفعيل الباقة المجانية ينتهي بانتهاء مدتها؛ التفعيلات القديمة بلا تاريخ تبقى سارية.
    const notExpired = !act?.expiresAt || new Date(act.expiresAt).getTime() > Date.now()
    out.freeActivated = !!act?.active && notExpired
    out.freeExpiresAt = act?.expiresAt || null
    // الباقة المجانية تُمنح مرة واحدة فقط: وجود أي سجل تفعيل مجاني سابق يقفلها للأبد.
    out.freeUsed = !!act && (act.freeUsed === true || !!act.activatedAt || !!act.active)
  } catch { /* يبقى غير مفعّل */ }

  try {
    out.licenseState = await getMerchantSubscriptionState(userId)
  } catch { out.licenseState = null }

  return out
}

async function loadState(force) {
  const u = auth.getCurrentUser()
  const userId = u?.id || null
  if (!userId) {
    cache = { userId: null, data: { ...EMPTY }, at: Date.now() }
    notify()
    return cache.data
  }
  const fresh = cache.userId === userId && cache.data && Date.now() - cache.at < FRESH_MS
  if (!force && fresh) return cache.data
  if (inflight) return inflight
  inflight = computeState(userId)
    .then((data) => {
      cache = { userId, data, at: Date.now() }
      notify()
      return data
    })
    .finally(() => { inflight = null })
  return inflight
}

export function useMerchantAccess() {
  const [user, setUser] = useState(auth.getCurrentUser())
  const [snapshot, setSnapshot] = useState(() => (cache.userId === (auth.getCurrentUser()?.id || null) ? cache.data : null))
  const [loadingAccess, setLoadingAccess] = useState(!snapshot)

  const refresh = useCallback(async (force = true) => {
    setUser(auth.getCurrentUser())
    setLoadingAccess(true)
    try { setSnapshot(await loadState(force)) } finally { setLoadingAccess(false) }
  }, [])

  useEffect(() => {
    const onChange = () => { setSnapshot(cache.data) }
    listeners.add(onChange)
    return () => { listeners.delete(onChange) }
  }, [])

  useEffect(() => { refresh(false) }, [refresh])

  // onAuthChange تُستدعى فوراً عند الاشتراك، لذا لا نُبطل النتيجة المخزّنة إلا إذا
  // تغيّر الحساب فعلاً — وإلا أعاد كل انتقال بين الشاشات نفس عمليات التحقق.
  useEffect(() => auth.onAuthChange((u) => {
    const uid = u?.id || null
    if (cache.userId !== uid) {
      cache = { userId: null, data: null, at: 0 }
      refresh(true)
    } else {
      refresh(false)
    }
  }), [refresh])

  useEffect(() => {
    if (!user) return undefined
    const sub = payments.onPayment(() => refresh(true))
    return sub.unsubscribe
  }, [user, refresh])

  // إعادة التحقق عند عودة التطبيق للواجهة، حتى يُقفل فوراً بعد انتهاء المدة بدل أن
  // يظل مفتوحاً ما دامت الصفحة مفتوحة.
  useEffect(() => {
    function onVisible() { if (document.visibilityState === 'visible') refresh(false) }
    document.addEventListener('visibilitychange', onVisible)
    return () => document.removeEventListener('visibilitychange', onVisible)
  }, [refresh])

  const s = snapshot || EMPTY
  const signedIn = !!user
  const licenseActive = s.licenseState?.status === LICENSE_STATUS.ACTIVE
  const licenseExpired = s.licenseState?.status === LICENSE_STATUS.EXPIRED
  const freeExpired = !!s.freeExpiresAt && new Date(s.freeExpiresAt).getTime() <= Date.now()

  // اشتراك منتهٍ يمنع الدخول ولو بقيت آثار تفعيل قديمة، إلا إذا كان هناك اشتراك
  // مدفوع نشط فعلياً عبر بوابة الدفع.
  const access = s.isOwner || s.hasSub || licenseActive || (!licenseExpired && s.freeActivated)

  return {
    user,
    signedIn,
    checked: !!snapshot || !signedIn,
    isOwner: s.isOwner,
    hasSub: s.hasSub,
    freeActivated: s.freeActivated,
    freeExpiresAt: s.freeExpiresAt,
    freeUsed: s.freeUsed,
    subPlanId: s.subPlanId,
    licenseState: s.licenseState,
    licenseExpired,
    freeExpired,
    expired: signedIn && !s.isOwner && !access && (licenseExpired || freeExpired),
    expiresAt: s.licenseState?.endDate || s.freeExpiresAt || null,
    loadingAccess: signedIn && (loadingAccess || !snapshot),
    access,
    merchantId: user?.id || null,
    refresh,
  }
}

/** Activate the free plan for the current signed-in user (no payment needed).
 *  The activation now carries the plan's own duration, so a free plan expires
 *  like any other subscription instead of granting permanent access. */
export async function activateFreePlan(plan) {
  const planObj = typeof plan === 'string' ? { id: plan } : (plan || {})
  const days = parseInt(planObj.durationDays, 10) || 30
  const now = new Date()
  // مرة واحدة فقط لكل تاجر — بعدها يجب الاشتراك في باقة مدفوعة.
  const prev = await db.get('merchantActivation', 'status').catch(() => null)
  if (prev && (prev.freeUsed === true || prev.activatedAt || prev.active)) {
    const err = new Error('FREE_ALREADY_USED')
    err.code = 'FREE_ALREADY_USED'
    throw err
  }
  await db.upsert('merchantActivation', {
    active: true,
    freeUsed: true,
    planId: planObj.id || 'basic',
    planName: planObj.name || '',
    durationDays: days,
    activatedAt: now.toISOString(),
    expiresAt: addDays(now, days).toISOString(),
  }, 'status')
  cache = { userId: null, data: null, at: 0 }
}

/** هل استخدم هذا الحساب الباقة المجانية من قبل؟ (قراءة مباشرة لمن لا يستخدم الـ hook) */
export async function getFreePlanUsage() {
  const act = await db.get('merchantActivation', 'status').catch(() => null)
  return {
    used: !!act && (act.freeUsed === true || !!act.activatedAt || !!act.active),
    expiresAt: act?.expiresAt || null,
  }
}
