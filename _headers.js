import { storeGet } from './_session-store.js'
const TOKEN_KEY = '__whacka_auth_token'
export function getAuthHeaders(extra = {}) {
  const headers = { ...extra }
  const token = storeGet(TOKEN_KEY)
  if (token) headers.Authorization = `Bearer ${token}`
  return headers
}
export function getHeaders() { return getAuthHeaders({ 'Content-Type': 'application/json' }) }
