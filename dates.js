// تنسيق موحّد للتواريخ بالتقويم الميلادي وبأرقام لاتينية — يمنع ظهور تواريخ
// هجرية أو أرقام مختلفة باختلاف إعدادات جهاز المستخدم.
const DATE_OPTS = { calendar: 'gregory', numberingSystem: 'latn', year: 'numeric', month: '2-digit', day: '2-digit' }
const TIME_OPTS = { hour: '2-digit', minute: '2-digit', hour12: true }

function safeDate(v) {
  if (!v) return null
  const d = v instanceof Date ? v : new Date(v)
  return Number.isNaN(d.getTime()) ? null : d
}

/** تاريخ ميلادي فقط: 2026/08/20 */
export function formatDate(v, fallback = '—') {
  const d = safeDate(v)
  if (!d) return fallback
  try { return new Intl.DateTimeFormat('ar', DATE_OPTS).format(d) } catch { return d.toISOString().slice(0, 10) }
}

/** تاريخ ميلادي + وقت: 2026/08/20 · 09:30 م */
export function formatDateTime(v, fallback = '—') {
  const d = safeDate(v)
  if (!d) return fallback
  try {
    const date = new Intl.DateTimeFormat('ar', DATE_OPTS).format(d)
    const time = new Intl.DateTimeFormat('ar', { ...TIME_OPTS, numberingSystem: 'latn' }).format(d)
    return `${date} · ${time}`
  } catch {
    return d.toISOString().replace('T', ' ').slice(0, 16)
  }
}

/** يضيف عدد أيام إلى تاريخ ويرجع Date. */
export function addDays(from, days) {
  const base = safeDate(from) || new Date()
  return new Date(base.getTime() + (parseInt(days, 10) || 0) * 86400000)
}

/** الوقت المتبقي بصيغة مقروءة (أيام وساعات). */
export function remainingText(endDate) {
  const d = safeDate(endDate)
  if (!d) return '—'
  const ms = d.getTime() - Date.now()
  if (ms <= 0) return 'منتهي'
  const days = Math.floor(ms / 86400000)
  const hours = Math.floor((ms % 86400000) / 3600000)
  if (days > 0) return `${days} يوم و ${hours} ساعة`
  const minutes = Math.floor((ms % 3600000) / 60000)
  return `${hours} ساعة و ${minutes} دقيقة`
}
