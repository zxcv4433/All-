import { useCallback, useEffect, useState } from 'react'
import {
  ensureLicense, getLicense, getSubscription, listMyRequests, listPlans,
  listPaymentMethods, createSubscriptionRequest, reportPayment, resolveSubscriptionState,
  getSupportContact,
} from './subscriptionService'

/** Merchant-side view of their own license + subscription + requests.
 *  Independent of the existing payments/merchantActivation gate — purely the
 *  manual-transfer license system surfaced under Settings → "الاشتراك والتفعيل". */
export function useLicense(merchantId) {
  const [license, setLicense] = useState(null)
  const [subscription, setSubscription] = useState(null)
  const [requests, setRequests] = useState([])
  const [plans, setPlans] = useState([])
  const [methods, setMethods] = useState([])
  const [support, setSupport] = useState(null)
  const [loading, setLoading] = useState(true)

  const refresh = useCallback(async () => {
    if (!merchantId) { setLoading(false); return }
    setLoading(true)
    try {
      const lic = await ensureLicense(merchantId)
      const [sub, reqs, pl, pm, sc] = await Promise.all([
        getSubscription(merchantId),
        listMyRequests(),
        listPlans(),
        listPaymentMethods(),
        getSupportContact(),
      ])
      setLicense(lic)
      // إذا تعذّرت قراءة سجل الاشتراك نفسه، تُستخدم النسخة المرآة المحفوظة في الرخصة.
      setSubscription(sub)
      setRequests(reqs || [])
      setPlans(pl || [])
      setMethods(pm || [])
      setSupport(sc || null)
    } finally {
      setLoading(false)
    }
  }, [merchantId])

  useEffect(() => { refresh() }, [refresh])

  const requestPlan = useCallback(async (plan, transfer) => {
    if (!license) return
    await createSubscriptionRequest({ merchantId, licenseKey: license.licenseKey, plan, transfer })
    await refresh()
  }, [license, merchantId, refresh])

  const confirmTransfer = useCallback(async (requestId, transfer) => {
    await reportPayment(requestId, transfer)
    await refresh()
  }, [refresh])

  const state = resolveSubscriptionState(subscription, license)

  return {
    loading,
    license,
    subscription: subscription?.endDate ? subscription : (license?.endDate ? license : subscription),
    state,
    status: state.status,
    requests,
    plans,
    methods,
    support,
    requestPlan,
    confirmTransfer,
    refresh,
  }
}

/** Re-export for callers that only need the derived status string. */
export { effectiveStatus, daysRemaining, resolveSubscriptionState } from './subscriptionService'
