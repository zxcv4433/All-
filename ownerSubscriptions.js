import { supabase } from './supabase'

const FUNCTION_URL = `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/owner-subscriptions`

export async function ownerSubscriptions(action, params = {}) {
  const { data: { session }, error: sessionError } = await supabase.auth.getSession()
  if (sessionError) throw sessionError
  if (!session?.access_token) throw Object.assign(new Error('انتهت الجلسة. سجّل الدخول مجدداً.'), { code: 'AUTH_REQUIRED' })

  const response = await fetch(FUNCTION_URL, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${session.access_token}`,
      apikey: import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ action, ...params }),
  })
  const payload = await response.json().catch(() => ({}))
  if (!response.ok || payload?.error) {
    const messages = {
      owner_only: 'هذه العملية متاحة للمالك فقط.',
      merchant_only: 'هذه العملية متاحة لحساب التاجر فقط.',
      invalid_session: 'انتهت الجلسة. سجّل الدخول مجدداً.',
      invalid_or_unavailable: 'كود التفعيل غير صحيح أو مستخدم أو منتهي.',
      plan_unavailable: 'باقة هذا الكود لم تعد متاحة.',
      profile_not_found: 'لم يكتمل ملف الحساب بعد. أعد تسجيل الدخول.',
    }
    throw Object.assign(new Error(messages[payload.error] || payload.error || `تعذر تنفيذ العملية (${response.status})`), { code: payload.error || 'REQUEST_FAILED', status: response.status })
  }
  return payload
}

export const redeemActivationCode = (code) => ownerSubscriptions('redeem_code', { code })
