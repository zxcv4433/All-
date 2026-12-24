/**
 * العملات المدعومة في تاجرلي.
 * كل تاجر يختار عملته من إعدادات المتجر، وتُطبّق على كل المبالغ:
 * الديون، كشوف الحساب، الأسعار، الطلبات، وروابط الدفع.
 */

export const CURRENCIES = [
  { code: 'USD', label: 'الدولار الأمريكي', short: 'دولار', symbol: '$', decimals: 2 },
  { code: 'SAR', label: 'الريال السعودي', short: 'ريال سعودي', symbol: 'ر.س', decimals: 2 },
  { code: 'YER', label: 'الريال اليمني', short: 'ريال يمني', symbol: 'ر.ي', decimals: 0 },
]

export const DEFAULT_CURRENCY = 'USD'

export function getCurrency(code) {
  return (
    CURRENCIES.find((c) => c.code === String(code || '').toUpperCase()) ||
    CURRENCIES.find((c) => c.code === DEFAULT_CURRENCY)
  )
}

/** رقم منسّق بفواصل الآلاف حسب دقة العملة (بدون رمز). */
export function formatAmount(amount, code) {
  const c = getCurrency(code)
  const n = Number(amount || 0)
  if (!Number.isFinite(n)) return '0'
  return n.toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: c.decimals })
}

/** مبلغ منسّق مع رمز العملة، مثال: "1,250 ر.س" */
export function formatMoney(amount, code) {
  return `${formatAmount(amount, code)} ${getCurrency(code).symbol}`
}

/** تقريب المبلغ إلى دقة العملة (لتفادي كسور غير منطقية في الريال اليمني). */
export function roundAmount(amount, code) {
  const c = getCurrency(code)
  const f = Math.pow(10, c.decimals)
  return Math.round(Number(amount || 0) * f) / f
}
