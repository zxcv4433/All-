import { useEffect, useRef, useState } from 'react'
import { db } from '../lib/db'
import { useLiveShared } from '../lib/useLive'

// جسر الروابط الواردة: المنصة تكتب كل رسالة قادمة من نموذج الموقع أو من
// Zapier/Make في مجموعة استقبال، وهذا الملف ينقلها تلقائياً إلى نظام العملاء
// المحتملين والطلبات الحالي مع ربطها بالتاجر الصحيح.
//
// النقل يستخدم معرّفاً ثابتاً مشتقاً من معرّف الرسالة الواردة (in_<id>) حتى لا
// يتكرر السجل مهما أُعيد فتح الشاشة، ولا يُعاد إنشاؤه بعد أن يغيّر التاجر حالته.

const claimed = new Set()

function forMerchant(rows, merchantId, isOwner) {
  return (rows || []).filter((r) => (r.merchantId ? String(r.merchantId) === String(merchantId) : !!isOwner))
}

function num(v) {
  const n = parseFloat(String(v ?? '').replace(/[^\d.-]/g, ''))
  return Number.isFinite(n) ? n : null
}

function normalizeItems(items) {
  if (Array.isArray(items)) {
    return items
      .map((it) => {
        if (it && typeof it === 'object') {
          return { name: it.name || it.title || it.product || 'منتج', qty: num(it.qty ?? it.quantity) || 1, price: num(it.price) ?? 0 }
        }
        return { name: String(it), qty: 1, price: 0 }
      })
      .filter((it) => it.name)
  }
  return []
}

function useBridge(collection, rows, { merchantId, isOwner, existing, enabled, build, target, groupId }) {
  const [pending, setPending] = useState(0)
  const busy = useRef(false)

  useEffect(() => {
    if (!enabled || !merchantId || !rows || !existing || busy.current) return
    const mine = forMerchant(rows, merchantId, isOwner)
    const have = new Set((existing || []).map((x) => x.id))
    const todo = mine.filter((r) => !have.has(`in_${r.id}`) && !claimed.has(`${collection}:${r.id}`)).slice(0, 25)
    setPending(todo.length)
    if (!todo.length) return
    busy.current = true
    ;(async () => {
      for (const r of todo) {
        claimed.add(`${collection}:${r.id}`)
        try {
          await db.insertShared(target, { ...build(r), merchantId }, `in_${r.id}`, {
            groupId,
            visibleTo: `user:${merchantId}`,
          })
        } catch {
          /* السجل موجود مسبقاً أو تعذّر الحفظ — يُعاد المحاولة في جلسة لاحقة */
        }
      }
      busy.current = false
      setPending(0)
    })()
    // build/target/groupId ثوابت لكل استدعاء، ولا تُدرج في التبعيات حتى لا تتكرر الدورة
  }, [rows, existing, merchantId, isOwner, enabled, collection])

  return { pending }
}

/** عملاء محتملون واردون من نموذج «اتصل بنا» في الموقع */
export function useInboundLeads({ merchantId, isOwner, existing, enabled = true }) {
  const { data: rows } = useLiveShared('inbound_leads', { order: '-createdAt', limit: 100 })
  const mine = forMerchant(rows, merchantId, isOwner)
  const { pending } = useBridge('inbound_leads', rows, {
    merchantId,
    isOwner,
    existing,
    enabled,
    target: 'leads',
    groupId: 'key:shop',
    build: (r) => ({
      name: r.name || 'زائر الموقع',
      phone: r.phone || '',
      email: r.email || '',
      budget: r.budget || '',
      timeline: r.timeline || '',
      interest: r.interest || '',
      status: 'new',
      source: r.source || 'website',
    }),
  })
  return { received: mine.length, pending }
}

/** طلبات واردة من أدوات الأتمتة (Zapier / Make) */
export function useInboundOrders({ merchantId, isOwner, existing, enabled = true }) {
  const { data: rows } = useLiveShared('inbound_orders', { order: '-createdAt', limit: 100 })
  const mine = forMerchant(rows, merchantId, isOwner)
  const { pending } = useBridge('inbound_orders', rows, {
    merchantId,
    isOwner,
    existing,
    enabled,
    target: 'orders',
    groupId: 'key:orders',
    build: (r) => {
      const items = normalizeItems(r.items)
      const total = num(r.total)
      return {
        customerName: r.customerName || 'عميل',
        customerPhone: r.customerPhone || '',
        items,
        total: total ?? items.reduce((s, it) => s + (it.price || 0) * (it.qty || 1), 0),
        text: !items.length ? (typeof r.items === 'string' ? r.items : r.text || '') : r.text || '',
        paid: false,
        method: 'automation',
        source: r.source || 'automation',
      }
    },
  })
  return { received: mine.length, pending }
}
