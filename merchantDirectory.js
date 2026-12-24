import { db } from '../lib/db'
import { useLiveShared } from '../lib/useLive'

// سجل التجار: كل حساب يسجّل دخوله إلى «تاجرلي» يُقيَّد هنا بسجل واحد معرّفه هو
// معرّف المستخدم نفسه. السجل مرئي لصاحبه ولمالك التطبيق فقط (creator-and-admin)،
// فلا يستطيع تاجر رؤية أسماء أو بُرد التجار الآخرين — العزل مطبَّق على الخادم لا في الواجهة.
const COLL = 'merchantAccounts'
const GROUP_KEY = 'key:tajirly-merchants'

/**
 * يُحدِّث بطاقة التاجر الحالي عند كل تسجيل دخول (الاسم، البريد، آخر ظهور).
 * يفشل بصمت عند انقطاع الاتصال — مجرد سجل حضور لا يعطّل التطبيق.
 */
// إشعار الحضور يُستدعى مع كل تحميل للتطبيق؛ بلا مُهلة كان يكتب سجلاً في كل مرة
// ويستهلك حد الكتابة بلا فائدة. مرة كل ست ساعات لكل جهاز تكفي تماماً.
const TOUCH_KEY = '__tajirly_last_seen_touch'
const TOUCH_EVERY_MS = 6 * 3600 * 1000

function recentlyTouched(userId) {
  try {
    const raw = window.localStorage.getItem(TOUCH_KEY)
    if (!raw) return false
    const [id, at] = raw.split('|')
    return id === userId && Date.now() - Number(at) < TOUCH_EVERY_MS
  } catch { return false }
}

function markTouched(userId) {
  try { window.localStorage.setItem(TOUCH_KEY, `${userId}|${Date.now()}`) } catch { /* تجاهل */ }
}

export async function recordMerchantSignIn(user) {
  if (!user?.id) return
  if (recentlyTouched(user.id)) return
  markTouched(user.id)
  const now = new Date().toISOString()
  try {
    const existing = await db.getShared(COLL, user.id).catch(() => null)
    if (existing) {
      await db.updateShared(COLL, user.id, {
        displayName: user.displayName || existing.displayName || '',
        email: user.email || existing.email || '',
        lastSeenAt: now,
      })
    } else {
      await db.insertShared(
        COLL,
        {
          userId: user.id,
          displayName: user.displayName || '',
          email: user.email || '',
          firstSeenAt: now,
          lastSeenAt: now,
        },
        user.id,
        { groupId: GROUP_KEY, visibleTo: 'creator-and-admin' },
      )
    }
  } catch {
    /* بدون اتصال أو بلا صلاحية — تجاهل */
  }
}

/** قائمة حسابات التجار — يعيدها الخادم كاملة لمالك التطبيق، وبسجل واحد لأي تاجر آخر. */
export function useMerchantAccounts() {
  return useLiveShared(COLL, { order: '-lastSeenAt', limit: 1000 })
}
