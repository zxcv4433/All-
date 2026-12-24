import { useEffect, useState, useRef } from 'react'
import { Plus, X, Trash2, Share2, ShoppingBag, ImagePlus, Loader2, MessageCircle, Pencil, Bot } from 'lucide-react'
import { db } from '../lib/db'
import { storage } from '../lib/storage'
import { useOfflineShared } from '../lib/useOffline'
import { share } from '../lib/share'
import { useMerchantAccess } from '../hooks/useMerchant'
import { useShopProfile } from '../hooks/useShopProfile'
import { useInboundOrders } from '../hooks/inboundBridge'
import InboundHint from '../components/InboundHint'

export default function Catalog() {
  const { merchantId, isOwner } = useMerchantAccess()
  const { data: products, loading } = useOfflineShared('products', { filters: { merchantId }, order: '-createdAt' })
  const { data: orders } = useOfflineShared('orders', { filters: { merchantId }, order: '-createdAt' })
  const { data: convos } = useOfflineShared('storeConversations', { filters: { merchantId }, order: '-updatedAt', limit: 30 })
  const { profile, type, fmt, currency } = useShopProfile(merchantId)
  const { received: inboundOrders } = useInboundOrders({ merchantId, isOwner, existing: orders })
  const [showAdd, setShowAdd] = useState(false)
  const [editing, setEditing] = useState(null)
  const [cat, setCat] = useState('all')
  // عدد الطلبات الكلي من الخادم — القائمة المحمّلة تُقتطع عند حدّ قراءة،
  // فكان العنوان يُظهر رقماً أقل من الحقيقة لدى التجار كثيري الطلبات.
  const [ordersTotal, setOrdersTotal] = useState(null)
  useEffect(() => {
    if (!merchantId) return undefined
    let cancelled = false
    db.countShared('orders', { merchantId })
      .then((n) => { if (!cancelled) setOrdersTotal(Number(n || 0)) })
      .catch(() => { if (!cancelled) setOrdersTotal(null) })
    return () => { cancelled = true }
  }, [merchantId, orders?.length])
  const loadedOrders = (orders || []).length
  const ordersCapped = ordersTotal != null && ordersTotal > loadedOrders
  const TypeIcon = type.icon

  const visible = (products || []).filter((p) => cat === 'all' || p.category === cat)

  async function removeProduct(p) {
    if (confirm(`حذف "${p.name}"؟ لا يمكن التراجع.`)) await db.deleteShared('products', p.id)
  }

  function shareCatalog() {
    // الرابط العام للتطبيق — رابط المعاينة الداخلي لا يفتح عند الآخرين
    const base = (import.meta.env.VITE_APP_URL || window.location.origin).replace(/\/$/, '')
    share.link({ title: 'كتالوج المتجر', text: 'تصفح منتجاتنا واطلب مباشرة عبر واتساب', url: `${base}/#/shop/${merchantId}` })
  }

  return (
    <div className="px-5 max-w-5xl mx-auto w-full">
      <header className="pt-4 pb-4 flex items-center justify-between">
        <div className="min-w-0">
          <h1 className="font-display font-900 text-2xl text-white flex items-center gap-2 truncate">
            <TypeIcon size={22} style={{ color: type.accent }} /> {profile?.shopName || 'المتجر'}
          </h1>
          <div className="flex items-center gap-2 mt-1.5 flex-wrap">
            <span className="text-[11px] font-bold px-2 py-0.5 rounded-full" style={{ backgroundColor: type.accent + '22', color: type.accent }}>{type.label}</span>
            {profile?.address && <span className="text-white/35 text-[11px]">{profile.address}</span>}
          </div>
          <p className="text-white/40 text-sm mt-1">{type.tagline}</p>
        </div>
        <button onClick={shareCatalog} className="flex items-center gap-1.5 bg-white/5 text-white text-xs font-bold px-3 py-2 rounded-xl">
          <Share2 size={14} /> مشاركة الكتالوج
        </button>
      </header>

      <div className="flex justify-between items-center mb-3">
        <h3 className="text-white/60 text-sm font-bold">القائمة ({products?.length || 0})</h3>
        <button onClick={() => setShowAdd(true)} className="flex items-center gap-1 text-primary text-sm font-bold">
          <Plus size={16} /> {type.productNoun} جديد
        </button>
      </div>

      <div className="flex gap-2 overflow-x-auto pb-2 mb-3">
        {['all', ...type.categories].map((c) => (
          <button
            key={c}
            onClick={() => setCat(c)}
            style={cat === c ? { backgroundColor: type.accent, color: '#08201e' } : undefined}
            className={`shrink-0 px-3 py-1.5 rounded-full text-[11px] font-bold ${cat === c ? '' : 'bg-white/5 text-white/50'}`}
          >
            {c === 'all' ? 'الكل' : c}
          </button>
        ))}
      </div>

      {loading ? (
        <p className="text-white/30 text-sm text-center py-10">جارِ التحميل…</p>
      ) : visible.length === 0 ? (
        <p className="text-white/30 text-sm text-center py-10">
          {products?.length ? 'لا يوجد شيء في هذا التصنيف.' : `لا يوجد ${type.productNoun} بعد. أضف أول ${type.productNoun} من الأعلى.`}
        </p>
      ) : (
        <div className="grid grid-cols-2 md:grid-cols-3 gap-3 mb-8">
          {visible.map((p) => (
            <div key={p.id} className="card-surface rounded-2xl p-3 relative">
              <div className="absolute top-2 left-2 flex gap-1.5 z-10">
                <button onClick={() => removeProduct(p)} aria-label="حذف" className="bg-black/45 rounded-full p-1.5 active:scale-90 transition-transform">
                  <Trash2 size={13} className="text-white/70" />
                </button>
                <button onClick={() => setEditing(p)} aria-label="تعديل" className="bg-black/45 rounded-full p-1.5 active:scale-90 transition-transform">
                  <Pencil size={13} className="text-white/70" />
                </button>
              </div>
              <button onClick={() => setEditing(p)} className="block w-full text-right">
                <ProductImage p={p} />
              </button>
              <p className="text-white font-bold text-sm mt-2 truncate">{p.name}</p>
              {(p.attr1 || p.attr2) && (
                <p className="text-white/35 text-[11px] truncate">{[p.attr1, p.attr2].filter(Boolean).join(' • ')}</p>
              )}
              <p className="font-display font-800 text-sm" style={{ color: type.accent }}>{fmt(p.price)}</p>
            </div>
          ))}
        </div>
      )}

      <div className="flex items-center gap-2 mb-3">
        <ShoppingBag size={16} className="text-primary" />
        <h3 className="text-white/60 text-sm font-bold">الطلبات الواردة ({ordersTotal ?? loadedOrders})</h3>
      </div>
      {ordersCapped && (
        <p className="text-white/40 text-[11px] mb-3 bg-white/5 rounded-xl px-3 py-2">
          تُعرض أحدث {loadedOrders} طلب من إجمالي {ordersTotal}. العدد أعلاه هو الإجمالي الكامل.
        </p>
      )}
      <InboundHint
        merchantId={merchantId}
        count={inboundOrders}
        title="استقبال الطلبات من Zapier / Make"
        note="أضف خطوة Webhook في Zapier أو Make والصق فيها الرابط الوارد الذي زوّدك به مالك التطبيق؛ أي طلب جديد يظهر هنا فوراً ضمن طلباتك."
        fields={['customerName', 'customerPhone', 'total', 'items[]', 'note', 'orderId', 'merchantId']}
      />

      {(!orders || orders.length === 0) ? (
        <p className="text-white/30 text-sm text-center py-8">لا يوجد طلبات بعد.</p>
      ) : (
        <div className="grid md:grid-cols-2 gap-3 mb-6">
          {orders.map((o) => (
            <div key={o.id} className="card-surface rounded-2xl p-4">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="text-white font-bold text-sm">{o.customerName || 'عميل'}</p>
                  <p className="text-white/30 text-xs mt-0.5">{o.customerPhone || 'بدون رقم واتساب'}</p>
                  {o.source === 'automation' && <span className="text-[10px] text-[rgb(var(--color-secondary))] font-bold">وارد من الأتمتة</span>}
                </div>
                {o.total != null && <p className="text-[rgb(var(--color-secondary))] font-bold text-sm shrink-0">{fmt(o.total)}</p>}
              </div>
              {o.items?.length > 0 ? (
                <ul className="text-white/40 text-xs mt-2 space-y-0.5">
                  {o.items.map((it, i) => (
                    <li key={i}>• {it.name} × {it.qty}</li>
                  ))}
                </ul>
              ) : o.text ? (
                <p className="text-white/40 text-xs mt-2 whitespace-pre-line">{o.text}</p>
              ) : null}
              {o.customerPhone && (
                <button
                  onClick={() => share.whatsapp(o.customerPhone, `مرحباً ${o.customerName || ''}، بخصوص طلبك: `)}
                  className="w-full mt-3 flex items-center justify-center gap-1.5 bg-primary/15 text-primary text-xs font-bold py-2.5 rounded-xl active:scale-95 transition-transform"
                >
                  <MessageCircle size={14} /> رد مباشر عبر واتساب
                </button>
              )}
            </div>
          ))}
        </div>
      )}

      <div className="flex items-center gap-2 mb-3">
        <Bot size={16} className="text-[rgb(var(--color-secondary))]" />
        <h3 className="text-white/60 text-sm font-bold">محادثات المساعد الذكي ({convos?.length || 0})</h3>
      </div>
      {(!convos || convos.length === 0) ? (
        <p className="text-white/30 text-sm text-center py-8">لا توجد محادثات بعد — تظهر هنا أسئلة عملائك داخل متجرك واهتماماتهم.</p>
      ) : (
        <div className="grid md:grid-cols-2 gap-3 mb-8">
          {convos.map((c) => (
            <div key={c.id} className="card-surface rounded-2xl p-4">
              <div className="flex items-start justify-between gap-2">
                <p className="text-white font-bold text-sm">{c.customerName || 'زائر لم يعرّف بنفسه'}</p>
                <span className="text-[10px] font-bold px-2 py-1 rounded-full bg-white/10 text-white/60 shrink-0">{CONVO_STATUS[c.status] || 'تصفح'}</span>
              </div>
              {c.customerPhone && <p className="text-white/30 text-xs mt-0.5">{c.customerPhone}</p>}
              {c.lastMessage && <p className="text-white/45 text-xs mt-2 leading-relaxed">«{c.lastMessage}»</p>}
              {c.interested?.length > 0 && (
                <p className="text-[rgb(var(--color-secondary))] text-[11px] mt-2 font-bold">اهتمّ بـ: {c.interested.join('، ')}</p>
              )}
              {c.customerPhone && (
                <button
                  onClick={() => share.whatsapp(c.customerPhone, `مرحباً ${c.customerName || ''}، لاحظنا اهتمامك بمنتجاتنا. كيف أقدر أساعدك؟`)}
                  className="w-full mt-3 flex items-center justify-center gap-1.5 bg-primary/15 text-primary text-xs font-bold py-2.5 rounded-xl active:scale-95 transition-transform"
                >
                  <MessageCircle size={14} /> متابعة عبر واتساب
                </button>
              )}
            </div>
          ))}
        </div>
      )}

      {showAdd && <ProductModal merchantId={merchantId} type={type} currency={currency} onClose={() => setShowAdd(false)} />}
      {editing && <ProductModal merchantId={merchantId} type={type} currency={currency} product={editing} onClose={() => setEditing(null)} />}
    </div>
  )
}

const CONVO_STATUS = {
  browsing: 'تصفّح',
  interested: 'مهتم بمنتج',
  contact_requested: 'طلب تواصل',
}

function ProductImage({ p }) {
  const [failed, setFailed] = useState(false)
  if (!p.imageUrl || failed) {
    return (
      <div className="w-full aspect-square rounded-xl bg-gradient-to-br from-primary/20 to-white/5 flex items-center justify-center text-white/30 font-display font-800 text-lg">
        {p.name?.[0] || '؟'}
      </div>
    )
  }
  return <img src={p.imageUrl} alt={p.name} onError={() => setFailed(true)} className="w-full aspect-square object-cover rounded-xl" />
}

function ProductModal({ merchantId, type, currency, product, onClose }) {
  const isEdit = !!product
  const [name, setName] = useState(product?.name || '')
  const [price, setPrice] = useState(product?.price != null ? String(product.price) : '')
  const [description, setDescription] = useState(product?.description || '')
  const [category, setCategory] = useState(product?.category || type.categories[0])
  const [attr1, setAttr1] = useState(product?.attr1 || '')
  const [attr2, setAttr2] = useState(product?.attr2 || '')
  const [imageUrl, setImageUrl] = useState(product?.imageUrl || '')
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const [uploading, setUploading] = useState(false)
  const fileRef = useRef(null)

  async function pickImage(e) {
    const file = e.target.files?.[0]
    if (!file) return
    setUploading(true)
    try {
      const { url } = await storage.upload(file, file.name || 'product.jpg')
      setImageUrl(url)
    } catch (err) {
      console.error(err)
      alert('تعذر رفع الصورة، حاول مرة أخرى')
    } finally {
      setUploading(false)
      e.target.value = ''
    }
  }

  async function save() {
    const amount = parseFloat(price)
    if (!name.trim()) return setError('الاسم مطلوب')
    if (!price || isNaN(amount) || amount < 0) return setError('أدخل سعراً صحيحاً')
    setError('')
    setSaving(true)
    try {
      const payload = { name: name.trim(), price: amount, description, imageUrl, merchantId, category, attr1, attr2, storeType: type.id }
      if (isEdit) await db.updateShared('products', product.id, payload)
      else await db.insertShared('products', payload, undefined, { visibleTo: 'public' })
      onClose()
    } catch (err) {
      console.error(err)
      setError('تعذر الحفظ، حاول مرة أخرى')
    } finally {
      setSaving(false)
    }
  }

  async function removeThis() {
    if (!confirm(`حذف "${product.name}"؟ لا يمكن التراجع.`)) return
    setSaving(true)
    try {
      await db.deleteShared('products', product.id)
      onClose()
    } catch (err) {
      console.error(err)
      setError('تعذر الحذف، حاول مرة أخرى')
      setSaving(false)
    }
  }

  return (
    <div className="fixed inset-0 bg-black/50 z-40 flex items-end md:items-center justify-center" style={{ height: 'var(--visual-height, 100dvh)' }}>
      <div className="w-full md:max-w-sm bg-[rgb(14,34,31)] rounded-t-3xl md:rounded-3xl p-6 overflow-y-auto" style={{ maxHeight: 'calc(var(--visual-height, 100dvh) - 2rem)' }}>
        <div className="flex justify-between items-center mb-4">
          <h3 className="font-display font-800 text-white">{isEdit ? `تعديل ${type.productNoun}` : `${type.productNoun} جديد`}</h3>
          <button onClick={onClose}><X className="text-white/50" size={20} /></button>
        </div>
        <div className="flex flex-col gap-3">
          <input ref={fileRef} type="file" accept="image/*" onChange={pickImage} className="hidden" />
          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            disabled={uploading}
            className="w-full aspect-[3/2] rounded-xl bg-white/5 border border-dashed border-white/15 flex flex-col items-center justify-center gap-2 overflow-hidden relative"
          >
            {uploading ? (
              <Loader2 className="text-white/50 animate-spin" size={22} />
            ) : imageUrl ? (
              <img src={imageUrl} alt="معاينة" className="w-full h-full object-cover" />
            ) : (
              <>
                <ImagePlus className="text-white/40" size={22} />
                <span className="text-white/40 text-xs">إضافة صورة المنتج</span>
              </>
            )}
          </button>
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder={`اسم ${type.productNoun}`} className="bg-white/5 rounded-xl px-4 py-3 text-white text-sm outline-none placeholder:text-white/30" />
          <input value={price} onChange={(e) => setPrice(e.target.value)} type="number" placeholder={`السعر (${currency?.symbol || ''})`} className="bg-white/5 rounded-xl px-4 py-3 text-white text-sm outline-none placeholder:text-white/30" />
          <select value={category} onChange={(e) => setCategory(e.target.value)} className="bg-white/5 rounded-xl px-4 py-3 text-white text-sm outline-none">
            {type.categories.map((c) => <option key={c} value={c} className="bg-[rgb(14,34,31)]">{c}</option>)}
          </select>
          <input value={attr1} onChange={(e) => setAttr1(e.target.value)} placeholder={type.attr1} className="bg-white/5 rounded-xl px-4 py-3 text-white text-sm outline-none placeholder:text-white/30" />
          <input value={attr2} onChange={(e) => setAttr2(e.target.value)} placeholder={type.attr2} className="bg-white/5 rounded-xl px-4 py-3 text-white text-sm outline-none placeholder:text-white/30" />
          <textarea value={description} onChange={(e) => setDescription(e.target.value)} placeholder="وصف قصير" rows={2} className="bg-white/5 rounded-xl px-4 py-3 text-white text-sm outline-none placeholder:text-white/30 resize-none" />
          <input value={imageUrl} onChange={(e) => setImageUrl(e.target.value)} placeholder="أو ألصق رابط صورة (اختياري)" className="bg-white/5 rounded-xl px-4 py-3 text-white text-sm outline-none placeholder:text-white/30" />
          {error && <p className="text-red-300 text-xs bg-red-500/10 rounded-xl px-3 py-2">{error}</p>}
          <button onClick={save} disabled={saving || uploading} className="bg-primary text-[rgb(8,24,22)] font-bold py-3 rounded-xl mt-1 active:scale-95 transition-transform disabled:opacity-50 flex items-center justify-center gap-2">
            {saving && <Loader2 size={16} className="animate-spin" />}
            {isEdit ? 'حفظ التعديلات' : 'حفظ'}
          </button>
          {isEdit && (
            <button onClick={removeThis} disabled={saving} className="flex items-center justify-center gap-1.5 text-red-300 text-sm font-bold py-2.5 rounded-xl bg-red-500/10 active:scale-95 transition-transform disabled:opacity-50">
              <Trash2 size={14} /> حذف {type.productNoun}
            </button>
          )}
        </div>
      </div>
    </div>
  )
}
