import { supabase } from './supabase'
import { auth } from './auth'
const BUCKET = 'tajirly-files'
function userId() { const id = auth.getCurrentUser()?.id; if (!id) throw Object.assign(new Error('سجّل الدخول أولاً.'), { code: 'AUTH_REQUIRED' }); return id }
export const files = {
  async list(options = {}) {
    const { data, error } = await supabase.storage.from(BUCKET).list(userId(), { limit: Math.min(1000, options.limit || 1000), sortBy: { column: 'created_at', order: 'desc' } })
    if (error) throw error
    const rows = (data || []).filter(x => x.name && !x.name.startsWith('.')).map(x => ({ id: `${userId()}/${x.name}`, path: `${userId()}/${x.name}`, filename: x.name, sizeBytes: x.metadata?.size || 0, contentType: x.metadata?.mimetype || 'application/octet-stream', createdAt: x.created_at, bucket: BUCKET }))
    const filtered = options.mimePrefix ? rows.filter(x => x.contentType.startsWith(options.mimePrefix)) : rows
    return { files: filtered, count: filtered.length, totalBytes: filtered.reduce((n, x) => n + x.sizeBytes, 0) }
  },
  async totalSize() { const result = await this.list(); return { bytes: result.totalBytes, count: result.count } },
}
