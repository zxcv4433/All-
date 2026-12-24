import { supabase } from './supabase'
import { storeSet, storeRemove } from './_session-store.js'

const TOKEN_KEY = '__whacka_auth_token'
const USER_KEY = '__whacka_auth_user'
const listeners = new Set()
let currentUser = null
let currentSession = null
let ownerRole = false

function toUser(user, profile) {
  if (!user) return null
  return {
    id: user.id,
    email: user.email || '',
    displayName: profile?.display_name || user.user_metadata?.display_name || user.email?.split('@')[0] || '',
    role: profile?.role || user.app_metadata?.role || 'merchant',
    createdAt: user.created_at,
  }
}

async function loadProfile(user) {
  if (!user) return null
  const { data, error } = await supabase.from('profiles').select('id,display_name,role').eq('id', user.id).maybeSingle()
  if (error && error.code !== 'PGRST116') console.warn('[auth] profile lookup:', error.message)
  return data || null
}

async function adoptAuthSession(session) {
  currentSession = session || null
  const user = session?.user || null
  const profile = await loadProfile(user)
  currentUser = toUser(user, profile)
  ownerRole = currentUser?.role === 'owner' || user?.app_metadata?.role === 'owner'
  if (session?.access_token) storeSet(TOKEN_KEY, session.access_token)
  else storeRemove(TOKEN_KEY)
  if (currentUser) storeSet(USER_KEY, JSON.stringify(currentUser))
  else storeRemove(USER_KEY)
  for (const fn of listeners) { try { fn(currentUser) } catch (e) { console.error('[auth]', e) } }
  return currentUser
}

supabase.auth.getSession().then(({ data }) => adoptAuthSession(data?.session || null)).catch((e) => console.error('[auth] session restore:', e))
supabase.auth.onAuthStateChange((_event, session) => {
  // Defer profile IO until after Supabase finishes its internal auth callback.
  queueMicrotask(() => { adoptAuthSession(session).catch((e) => console.error('[auth] session adoption:', e)) })
})

export const auth = {
  async signIn(options = {}) {
    if (currentSession?.access_token && currentUser) return currentUser
    const email = options.email || window.prompt('البريد الإلكتروني')
    if (!email) return null
    const password = options.password || window.prompt('كلمة المرور')
    if (!password) return null
    return this.login({ email, password })
  },
  async login({ email, password } = {}) {
    if (!email || !password) throw new Error('أدخل البريد الإلكتروني وكلمة المرور.')
    const { data, error } = await supabase.auth.signInWithPassword({ email: String(email).trim().toLowerCase(), password })
    if (error) throw error
    return adoptAuthSession(data.session)
  },
  async signUp({ email, password, displayName = '' } = {}) {
    if (!email || !password) throw new Error('البريد الإلكتروني وكلمة المرور مطلوبان.')
    if (String(password).length < 8) throw new Error('كلمة المرور يجب أن تتكون من 8 أحرف على الأقل.')
    const { data, error } = await supabase.auth.signUp({
      email: String(email).trim().toLowerCase(), password,
      options: { data: { display_name: String(displayName || '').trim() } },
    })
    if (error) throw error
    if (data.session) return adoptAuthSession(data.session)
    return { id: data.user?.id, email: data.user?.email, displayName, role: 'merchant', needsEmailConfirmation: true }
  },
  async signOut() {
    const { error } = await supabase.auth.signOut()
    if (error) throw error
    currentSession = null; currentUser = null; ownerRole = false
    storeRemove(TOKEN_KEY); storeRemove(USER_KEY)
    for (const fn of listeners) { try { fn(null) } catch {} }
  },
  getCurrentUser() { return currentUser },
  isAuthenticated() { return !!currentSession?.access_token && !!currentUser },
  isAppOwner() { return ownerRole },
  getToken() { return currentSession?.access_token || null },
  onAuthChange(callback) {
    listeners.add(callback)
    try { callback(currentUser) } catch {}
    return () => listeners.delete(callback)
  },
}

export function adoptSession(user) {
  // Compatibility shim for legacy team module. Whacka team provisioning is not supported in standalone mode.
  currentUser = user || null
  for (const fn of listeners) { try { fn(currentUser) } catch {} }
  return currentUser
}
