/**
 * حالة الاتصال بالشبكة — مصدر واحد لكل التطبيق.
 *
 * يُستخدم في:
 *   - مؤشر «متصل / غير متصل / جاري المزامنة».
 *   - طبقة الأعمال (ledgerService) لاختيار مسار الحفظ: مباشر أم طابور محلي.
 */

import { useEffect, useState } from 'react'

export function isOnline() {
  if (typeof navigator === 'undefined' || !('onLine' in navigator)) return true
  return navigator.onLine
}

export function useNetwork() {
  const [online, setOnline] = useState(isOnline)

  useEffect(() => {
    const goOnline = () => setOnline(true)
    const goOffline = () => setOnline(false)
    window.addEventListener('online', goOnline)
    window.addEventListener('offline', goOffline)
    return () => {
      window.removeEventListener('online', goOnline)
      window.removeEventListener('offline', goOffline)
    }
  }, [])

  return online
}
