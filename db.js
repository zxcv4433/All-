import { supabase } from './supabase'

const MAX_ROWS = 1000
const clone = (v) => v == null ? v : structuredClone(v)
const makeId = () => globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(36).slice(2)}`
const getUid = async () => {
  const { data: { user }, error } = await supabase.auth.getUser()
  if (error || !user) throw Object.assign(new Error('يجب تسجيل الدخول أولاً.'), { code: 'AUTH_REQUIRED' })
  return user.id
}
const fail = (error, fallback = 'تعذر تنفيذ عملية قاعدة البيانات') => {
  if (!error) return
  const e = new Error(error.message || fallback)
  e.code = error.code || 'DATABASE_ERROR'
  e.status = error.status
  throw e
}
const rowToRecord = (row) => row ? ({ ...(row.payload || {}), id: row.record_id, createdAt: row.created_at, updatedAt: row.updated_at }) : null
const getPath = (obj, path) => String(path).split('.').reduce((v, k) => v?.[k], obj)
function matchValue(actual, expected) {
  if (!expected || typeof expected !== 'object' || Array.isArray(expected) || expected instanceof Date) return actual === expected
  for (const [op, value] of Object.entries(expected)) {
    if (op === 'eq' && actual !== value) return false
    if (op === 'ne' && actual === value) return false
    if (op === 'gt' && !(actual > value)) return false
    if (op === 'gte' && !(actual >= value)) return false
    if (op === 'lt' && !(actual < value)) return false
    if (op === 'lte' && !(actual <= value)) return false
    if (op === 'in' && !value.includes(actual)) return false
    if (op === 'between' && !(actual >= value[0] && actual <= value[1])) return false
  }
  return true
}
function filterRows(rows, filters = {}) {
  return rows.filter(row => Object.entries(filters || {}).every(([key, expected]) => matchValue(getPath(row, key), expected)))
}
function sortRows(rows, order) {
  if (!order) return rows
  const desc = String(order).startsWith('-')
  const field = desc ? String(order).slice(1) : String(order)
  return rows.sort((a, b) => {
    const av = getPath(a, field); const bv = getPath(b, field)
    if (av == null && bv == null) return 0
    if (av == null) return desc ? 1 : -1
    if (bv == null) return desc ? -1 : 1
    const n = av > bv ? 1 : av < bv ? -1 : 0
    return desc ? -n : n
  })
}
async function fetchRows(collection, shared = false) {
  const uid = await getUid()
  let q = supabase.from('app_records').select('owner_id,record_id,payload,is_public,created_at,updated_at').eq('collection', collection).limit(MAX_ROWS)
  if (!shared) q = q.eq('owner_id', uid).eq('is_public', false)
  else q = q.eq('is_public', true)
  const { data, error } = await q
  fail(error)
  return (data || []).map(rowToRecord)
}
async function getRow(collection, id, shared = false) {
  const uid = await getUid()
  let q = supabase.from('app_records').select('owner_id,record_id,payload,is_public,created_at,updated_at').eq('collection', collection).eq('record_id', String(id)).limit(1)
  if (!shared) q = q.eq('owner_id', uid).eq('is_public', false)
  const { data, error } = await q.maybeSingle()
  fail(error)
  return data || null
}
async function saveRecord(collection, data, id, { shared = false, visibleTo, preservePublic = false } = {}) {
  const uid = await getUid()
  const recordId = String(id ?? data?.id ?? makeId())
  const payload = { ...clone(data || {}) }; delete payload.id
  let isPublic = !!(shared && visibleTo === 'public')
  if (preservePublic) { const old = await getRow(collection, recordId, true); isPublic = !!old?.is_public }
  const row = { owner_id: uid, collection, record_id: recordId, payload, is_public: isPublic, updated_at: new Date().toISOString() }
  const { data: saved, error } = await supabase.from('app_records').upsert(row, { onConflict: 'owner_id,collection,record_id' }).select('record_id,payload,created_at,updated_at').single()
  fail(error)
  return rowToRecord(saved)
}
async function deleteRecord(collection, id, shared = false) {
  const uid = await getUid()
  let q = supabase.from('app_records').delete().eq('owner_id', uid).eq('collection', collection).eq('record_id', String(id))
  if (!shared) q = q.eq('is_public', false)
  const { data, error } = await q.select('record_id')
  fail(error)
  return !!data?.length
}
async function all(collection, filters, options, shared = false) {
  let rows = filterRows(await fetchRows(collection, shared), filters)
  rows = sortRows(rows, options?.order)
  const offset = Math.max(0, Number(options?.offset || 0))
  const limit = Math.max(0, Math.min(MAX_ROWS, Number(options?.limit ?? MAX_ROWS)))
  return rows.slice(offset, offset + limit)
}
function unsupported(name) { throw Object.assign(new Error(`العملية ${name} غير مدعومة في وضع Supabase المستقل حالياً.`), { code: 'UNSUPPORTED_OPERATION' }) }

export const db = {
  async insert(collection, data, id, options = {}) { return saveRecord(collection, data, id, options) },
  async upsert(collection, data, id) { if (!id && !data?.id) throw new Error('db.upsert() requires an id'); return saveRecord(collection, data, id) },
  async insertMany(collection, rows, options = {}) {
    if (!Array.isArray(rows) || rows.length > 500) throw new Error('insertMany يقبل حتى 500 سجل في كل مرة.')
    const uid = await getUid()
    const values = rows.map(item => { const payload = { ...clone(item) }; const id = String(options.idField ? item?.[options.idField] : (item?.id || makeId())); delete payload.id; return { owner_id: uid, collection, record_id: id, payload, is_public: false } })
    if (!values.length) return []
    const { data, error } = await supabase.from('app_records').upsert(values, { onConflict: 'owner_id,collection,record_id' }).select('record_id,payload,created_at,updated_at')
    fail(error); return (data || []).map(rowToRecord)
  },
  async select(collection, filters = {}, options = {}) { return all(collection, filters, options, false) },
  async selectAll(collection, filters = {}, options = {}) { const rows = await all(collection, filters, { ...options, limit: MAX_ROWS }, false); if (rows.length >= MAX_ROWS && options.max && rows.length >= options.max) throw new Error('تجاوزت القراءة الحد الأقصى؛ استخدم مرشحات أضيق.'); return rows },
  async get(collection, id) { return rowToRecord(await getRow(collection, id, false)) },
  async update(collection, id, patch) { const old = await this.get(collection, id); if (!old) return null; return saveRecord(collection, { ...old, ...clone(patch), id: undefined }, id) },
  async delete(collection, id) { return deleteRecord(collection, id, false) },
  async selectShared(collection, filters = {}, options = {}) { return all(collection, filters, options, true) },
  async selectAllShared(collection, filters = {}, options = {}) { return all(collection, filters, { ...options, limit: MAX_ROWS }, true) },
  async getShared(collection, id) { return rowToRecord(await getRow(collection, id, true)) },
  async insertShared(collection, data, id, options = {}) { return saveRecord(collection, data, id, { shared: true, visibleTo: options?.visibleTo }) },
  async upsertShared(collection, data, id, groupIdOrOptions, legacyOptions) {
    const opts = typeof groupIdOrOptions === 'object' ? groupIdOrOptions : (legacyOptions || {})
    if (!id && !data?.id) throw new Error('db.upsertShared() requires an id')
    return saveRecord(collection, data, id, { shared: true, visibleTo: opts.visibleTo })
  },
  async insertManyShared(collection, rows, options = {}) {
    if (!Array.isArray(rows) || rows.length > 500) throw new Error('insertManyShared يقبل حتى 500 سجل.')
    const uid = await getUid()
    const values = rows.map(item => { const payload = { ...clone(item) }; const id = String(options.idField ? item?.[options.idField] : (item?.id || makeId())); delete payload.id; return { owner_id: uid, collection, record_id: id, payload, is_public: options.visibleTo === 'public' } })
    if (!values.length) return []
    const { data, error } = await supabase.from('app_records').upsert(values, { onConflict: 'owner_id,collection,record_id' }).select('record_id,payload,created_at,updated_at')
    fail(error); return (data || []).map(rowToRecord)
  },
  async updateShared(collection, id, patch) { const old = await getRow(collection, id, true); if (!old) return null; const uid = await getUid(); if (old.owner_id !== uid) throw Object.assign(new Error('لا تملك صلاحية تعديل هذا السجل.'), { code: 'FORBIDDEN' }); return saveRecord(collection, { ...(old.payload || {}), ...clone(patch) }, id, { shared: true, preservePublic: true }) },
  async deleteShared(collection, id) { return deleteRecord(collection, id, true) },
  async count(collection, filters = {}) { return (await all(collection, filters, {}, false)).length },
  async countShared(collection, filters = {}) { return (await all(collection, filters, {}, true)).length },
  async sum(collection, field, filters = {}) { return (await all(collection, filters, {}, false)).reduce((n, r) => n + (Number(getPath(r, field)) || 0), 0) },
  async sumShared(collection, field, filters = {}) { return (await all(collection, filters, {}, true)).reduce((n, r) => n + (Number(getPath(r, field)) || 0), 0) },
  async avg(collection, field, filters = {}) { const rows = await all(collection, filters, {}, false); return rows.length ? rows.reduce((n,r)=>n+(Number(getPath(r,field))||0),0)/rows.length : null },
  async avgShared(collection, field, filters = {}) { const rows = await all(collection, filters, {}, true); return rows.length ? rows.reduce((n,r)=>n+(Number(getPath(r,field))||0),0)/rows.length : null },
  async search(collection, query, options = {}) { const q = String(query || '').toLocaleLowerCase(); return (await all(collection, {}, options, false)).filter(r => (options.fields || Object.keys(r)).some(f => String(getPath(r, f) ?? '').toLocaleLowerCase().includes(q))) },
  async searchShared(collection, query, options = {}) { const q = String(query || '').toLocaleLowerCase(); return (await all(collection, {}, options, true)).filter(r => (options.fields || Object.keys(r)).some(f => String(getPath(r, f) ?? '').toLocaleLowerCase().includes(q))) },
  async groupBy(collection, groupField, options = {}) { return groupRows(await all(collection, options.filters || {}, {}, false), groupField, options) },
  async groupByShared(collection, groupField, options = {}) { return groupRows(await all(collection, options.filters || {}, {}, true), groupField, options) },
  async increment(collection, id, field, by = 1) { const row = await this.get(collection, id); if (!row) return null; const next = Number(getPath(row, field) || 0) + Number(by || 0); const patch = { ...row }; const parts = String(field).split('.'); let at = patch; while (parts.length > 1) { const p = parts.shift(); at[p] = { ...(at[p] || {}) }; at = at[p] } at[parts[0]] = next; return saveRecord(collection, patch, id) },
  async incrementShared(collection, id, field, by = 1) { const row = await this.getShared(collection, id); if (!row) return null; const patch = { ...row }; const parts = String(field).split('.'); let at = patch; while (parts.length > 1) { const p = parts.shift(); at[p] = { ...(at[p] || {}) }; at = at[p] } at[parts[0]] = Number(at[parts[0]] || 0) + Number(by || 0); return saveRecord(collection, patch, id, { shared: true, visibleTo: 'public' }) },
  async history() { return [] },
  async batch() { unsupported('batch (atomic)') },
  async setSecret() { unsupported('setSecret') },
  async checkSecret() { unsupported('checkSecret') },
  async readSecret() { unsupported('readSecret') },
  async clearSecret() { unsupported('clearSecret') },
  async migrateSharedToGroup() { unsupported('migrateSharedToGroup') },
  subscribe(collection, callback) { return poll(this, collection, callback, false) },
  subscribeShared(collection, callback) { return poll(this, collection, callback, true) },
}

function groupRows(rows, groupField, options) {
  const fields = Array.isArray(groupField) ? groupField : [groupField]
  const groups = new Map()
  for (const row of rows) {
    const values = fields.map(f => typeof f === 'object' ? (() => { const v = getPath(row, Object.values(f)[0]); const d = new Date(v); const unit = Object.keys(f)[0]; return Number.isNaN(d.getTime()) ? null : unit === 'month' ? d.toISOString().slice(0,7) : d.toISOString().slice(0,10) })() : getPath(row, f))
    const key = values.length === 1 ? values[0] : values
    const hash = JSON.stringify(key)
    const g = groups.get(hash) || { key, count: 0, value: 0, _values: [] }
    g.count++; if (options.agg && options.field) g._values.push(Number(getPath(row, options.field)) || 0)
    groups.set(hash, g)
  }
  let out = [...groups.values()].map(g => { if (options.agg === 'sum') g.value = g._values.reduce((a,b)=>a+b,0); else if (options.agg === 'avg') g.value = g._values.length ? g._values.reduce((a,b)=>a+b,0)/g._values.length : 0; else if (options.agg === 'min') g.value = Math.min(...g._values); else if (options.agg === 'max') g.value = Math.max(...g._values); delete g._values; return g })
  const order = options.order || '-count'; const desc = order.startsWith('-'); const field = desc ? order.slice(1) : order
  out.sort((a,b)=>{ const av=field==='key'?JSON.stringify(a.key):a[field]; const bv=field==='key'?JSON.stringify(b.key):b[field]; return (av>bv?1:av<bv?-1:0)*(desc?-1:1) })
  const offset = Number(options.offset || 0); const limit = Math.min(20000, Number(options.limit || 100)); out = out.slice(offset, offset+limit); out.next = offset+limit < groups.size ? offset+limit : null; return out
}
function poll(api, collection, callback, shared) {
  let stopped = false; let previous = new Map()
  const read = shared ? api.selectShared.bind(api) : api.select.bind(api)
  const run = async () => {
    try {
      const rows = await read(collection, {}, { limit: 1000 })
      const next = new Map(rows.map(r => [String(r.id), r]))
      for (const [id, row] of next) { const old = previous.get(id); if (!old) callback({ type: 'INSERT', data: row }); else if (JSON.stringify(old) !== JSON.stringify(row)) callback({ type: 'UPDATE', data: row }) }
      for (const [id, row] of previous) if (!next.has(id)) callback({ type: 'DELETE', data: row })
      previous = next
    } catch (e) { console.warn('[db] subscription poll:', e.message) }
  }
  run(); const timer = setInterval(() => { if (!stopped) run() }, 5000)
  return { unsubscribe() { stopped = true; clearInterval(timer) } }
}
