import { useEffect, useState } from 'react'
import { db } from '../lib/db'
import { getStoreType } from '../storeTypes'
import { getCurrency, formatMoney, DEFAULT_CURRENCY } from '../currency'

/** Loads one merchant's shop profile (name, address, whatsapp, store type, currency). */
export function useShopProfile(merchantId) {
  const [profile, setProfile] = useState(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let alive = true
    if (!merchantId) { setProfile(null); setLoading(false); return undefined }
    setLoading(true)
    db.getShared('shopProfile', merchantId)
      .then((p) => { if (alive) { setProfile(p || null); setLoading(false) } })
      .catch(() => { if (alive) { setProfile(null); setLoading(false) } })
    return () => { alive = false }
  }, [merchantId])

  const code = profile?.currency || DEFAULT_CURRENCY

  return {
    profile,
    loading,
    type: getStoreType(profile?.storeType),
    currencyCode: code,
    currency: getCurrency(code),
    fmt: (amount) => formatMoney(amount, code),
  }
}

/** عملة التاجر الحالية + دالة تنسيق جاهزة. */
export function useCurrency(merchantId) {
  const { currencyCode, currency, fmt, loading } = useShopProfile(merchantId)
  return { currencyCode, currency, fmt, loading }
}
