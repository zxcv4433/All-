import { supabase } from './supabase'
import { auth } from './auth'

const BUCKET = 'tajirly-files'
const MAX_BYTES = 25 * 1024 * 1024
const safeName = (name) => String(name || 'file.bin').replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 120) || 'file.bin'
const uid = () => { const id = auth.getCurrentUser()?.id; if (!id) throw Object.assign(new Error('سجّل الدخول قبل رفع الملفات.'), { code: 'AUTH_REQUIRED' }); return id }

export const storage = {
  async upload(blob, filename = blob?.name || 'file.bin', options = {}) {
    if (filename && typeof filename === 'object') { options = filename; filename = blob?.name || 'file.bin' }
    if (!(blob instanceof Blob)) throw new Error('الملف المرسل غير صالح.')
    if (blob.size > MAX_BYTES) throw Object.assign(new Error('حجم الملف يتجاوز 25 ميغابايت.'), { code: 'PAYLOAD_TOO_LARGE' })
    const userId = uid()
    const path = `${userId}/${crypto.randomUUID()}-${safeName(filename)}`
    const { data, error } = await supabase.storage.from(BUCKET).upload(path, blob, { contentType: blob.type || 'application/octet-stream', upsert: false })
    if (error) throw error
    const { data: signed, error: signError } = await supabase.storage.from(BUCKET).createSignedUrl(data.path, 60 * 60 * 24 * 7)
    if (signError) throw signError
    return { url: signed.signedUrl, path: data.path, bucket: BUCKET, filename: String(filename), sizeBytes: blob.size, contentType: blob.type || 'application/octet-stream' }
  },
  async fromUrl(source, options = {}) {
    const url = typeof source === 'string' ? source : ''
    if (!url) throw new Error('fromUrl يحتاج رابط HTTP/HTTPS مباشر.');
    const parsed = new URL(url)
    if (!['https:', 'http:'].includes(parsed.protocol)) throw new Error('نوع الرابط غير مدعوم.')
    const response = await fetch(parsed.toString())
    if (!response.ok) throw new Error(`تعذر تنزيل الملف (${response.status}).`)
    const blob = await response.blob()
    return this.upload(blob, options.filename || parsed.pathname.split('/').pop() || 'remote-file', options)
  },
  async createSignedUrl(path, expiresIn = 3600) {
    const userId = uid()
    if (!String(path).startsWith(`${userId}/`)) throw new Error('لا تملك صلاحية الوصول إلى هذا الملف.')
    const { data, error } = await supabase.storage.from(BUCKET).createSignedUrl(path, expiresIn)
    if (error) throw error
    return data.signedUrl
  },
  async remove(path) {
    const userId = uid()
    if (!String(path).startsWith(`${userId}/`)) throw new Error('لا تملك صلاحية حذف هذا الملف.')
    const { error } = await supabase.storage.from(BUCKET).remove([path])
    if (error) throw error
    return true
  },
}
