import { useEffect, useState } from 'react'
import { useParams } from 'react-router-dom'
import { ShoppingCart, X, CreditCard, Loader2, CheckCircle2, MapPin } from 'lucide-react'
import { getStoreType } from '../storeTypes'
import { db } from '../lib/db'
import { share } from '../lib/share'
import { payments } from '../lib/payments'
import { whatsapp } from '../lib/whatsapp'
import { formatMoney, DEFAULT_CURRENCY, getCurrency } from '../currency'
import StoreAssistant from '../components/StoreAssistant'
import { getAssistantConfig } from '../hooks/storeAssistant'

export default function PublicCatalog() {
  const { merchantId } = useParams()
  const [products, setProducts] = useState(null)
  const [profile, setProfile] = useState(null)
  const [cart, setCart] = useState({})
  const [showCheckout, setShowCheckout] = useState(false)
  const [customerName, setCustomerName] = useState('')
  const [customerPhone, setCustomerPhone] = useState('')
  const [payAvailable, setPayAvailable] = useState(false)
  const [paying, setPaying] = useState(false)
  const [paidNotice, setPaidNotice] = useState(false)
  const [cat, setCat] = useState('all')
  const [assistant, setAssistant] = useState(null)

  useEffect(() => {
    if (!merchantId) return
    db.selectShared('products', { merchantId }, { order: '-createdAt' }).then(setProducts).catch(() => setProducts([]))
    db.getShared('shopProfile', merchantId).then(setProfile).catch(() => setProfile(null))
    payments.status().then((s) => setPayAvailable(!!s.available)).catch(() => setPayAvailable(false))
    getAssistantConfig(merchantId).then(setAssistant).catch(() => setAssistant(null))
  }, [merchantId])

  // Reconcile a successful redirect back from an online payment.
  useEffect(() => {
    const q = new URLSearchParams(window.location.search)
    if (q.get('payment') !== 'success') return
    const orderId = q.get('order')
    if (!orderId) return
    db.getShared('orders', orderId).then(async (o) => {
      if (!o || o.paid) return
      await db.updateShared('orders', orderId, { paid: true })
      setPaidNotice(true)
      // يُقرأ رقم التاجر من قاعدة البيانات هنا لأن بيانات المتجر قد لا تكون حُمّلت بعد
      const shop = await db.getShared('shopProfile', o.merchantId || merchantId).catch(() => null)
      if (shop?.ownerWhatsapp) {
        whatsapp.send({
          to: shop.ownerWhatsapp,
          text: `تم استلام دفعة إلكترونية لطلب جديد من ${o.customerName} (${o.customerPhone}) بمبلغ ${o.total}.`,
          idempotencyKey: `order-paid-notify-${orderId}`,
        }).catch(() => {})
      }
      if (o.customerPhone) {
        whatsapp.send({
          to: o.customerPhone,
          text: `شكراً ${o.customerName}، تم استلام دفعتك بنجاح لطلبك. سنتواصل معك قريباً بخصوص التوصيل.`,
          idempotencyKey: `order-paid-receipt-${orderId}`,
        }).catch(() => {})
      }
    }).catch(() => {})
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  function add(p, qty = 1) {
    setCart((c) => ({ ...c, [p.id]: { ...p, qty: (c[p.id]?.qty || 0) + (qty || 1) } }))
  }

  const type = getStoreType(profile?.storeType)
  const currencyCode = profile?.currency || DEFAULT_CURRENCY
  const fmt = (n) => formatMoney(n, currencyCode)
  const TypeIcon = type.icon
  const visible = (products || []).filter((p) => cat === 'all' || p.category === cat)
  const items = Object.values(cart)
  const total = items.reduce((s, i) => s + i.price * i.qty, 0)
  const profileRef = profile || {}

  function order() {
    if (!profile?.ownerWhatsapp) return alert('لم يتم إعداد رقم واتساب المتجر بعد.')
    if (!customerName || !customerPhone) return alert('يرجى إدخال اسمك ورقم واتساب للتواصل معك.')
    const text = `طلب جديد من ${customerName} (${customerPhone}):\n` + items.map((i) => `• ${i.name} × ${i.qty}`).join('\n') + `\nالإجمالي: ${fmt(total)}`
    share.whatsappOrder({
      phone: profile.ownerWhatsapp,
      text,
      record: { items, total, customerName, customerPhone, paid: false, merchantId },
      collection: 'orders',
      groupId: 'key:orders',
      visibleTo: `user:${merchantId}`,
    })
    setShowCheckout(false)
  }

  async function payOnline() {
    if (!customerName || !customerPhone) return alert('يرجى إدخال اسمك ورقم واتساب للتواصل معك.')
    setPaying(true)
    try {
      const orderId = `ord-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
      await db.insertShared('orders', { items, total, customerName, customerPhone, paid: false, method: 'online', merchantId }, orderId, { groupId: 'key:orders', visibleTo: `user:${merchantId}` })
      const base = `${window.location.origin}${window.location.pathname}`
      await payments.checkout({
        sku: `order-${orderId}`,
        name: `طلب من ${customerName}`,
        amount: total,
        currency: currencyCode,
        successPath: `${base}?payment=success&order=${orderId}#/shop/${merchantId}`,
        cancelPath: `${base}?payment=canceled&order=${orderId}#/shop/${merchantId}`,
        metadata: { orderId },
      })
    } catch (e) {
      setPaying(false)
      alert(payErrorText(e))
    }
  }

  return (
    <div className="min-h-full pb-32 pt-[env(safe-area-inset-top,0px)]">
      {paidNotice && (
        <div className="fixed top-3 left-1/2 -translate-x-1/2 z-40 bg-primary text-[rgb(8,24,22)] px-4 py-2.5 rounded-xl text-sm font-bold flex items-center gap-2">
          <CheckCircle2 size={16} /> تم الدفع بنجاح، شكراً لك!
        </div>
      )}
      <header
        className="px-5 pt-8 pb-6 text-center"
        style={{ background: `linear-gradient(180deg, ${type.accent}26 0%, transparent 100%)` }}
      >
        <div className="w-14 h-14 rounded-2xl flex items-center justify-center mx-auto mb-3" style={{ backgroundColor: type.accent + '26' }}>
          <TypeIcon size={26} style={{ color: type.accent }} />
        </div>
        <h1 className="font-display font-900 text-xl text-white">{profile?.shopName || 'متجرنا'}</h1>
        <span className="inline-block mt-2 text-[11px] font-bold px-2.5 py-0.5 rounded-full" style={{ backgroundColor: type.accent + '22', color: type.accent }}>{type.label}</span>
        <p className="text-white/45 text-sm mt-2">{type.tagline}</p>
        {profile?.address && (
          <p className="text-white/30 text-xs mt-1.5 flex items-center justify-center gap-1">
            <MapPin size={12} /> {profile.address}
          </p>
        )}
      </header>

      {products?.length > 0 && (
        <div className="px-5 max-w-3xl mx-auto flex gap-2 overflow-x-auto pb-3">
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
      )}

      <div className="px-5 grid grid-cols-2 md:grid-cols-3 gap-3 max-w-3xl mx-auto">
        {!merchantId ? (
          <p className="col-span-full text-white/30 text-center text-sm py-10">رابط المتجر غير صالح.</p>
        ) : products === null ? (
          <p className="col-span-full text-white/30 text-center text-sm py-10">جارِ التحميل…</p>
        ) : visible.length === 0 ? (
          <p className="col-span-full text-white/30 text-center text-sm py-10">لا يوجد معروض حالياً في هذا التصنيف.</p>
        ) : (
          visible.map((p) => <ProductCard key={p.id} p={p} accent={type.accent} fmt={fmt} onAdd={() => add(p)} qty={cart[p.id]?.qty} />)
        )}
      </div>

      {items.length > 0 && (
        <div className="fixed bottom-0 left-0 right-0 pb-[env(safe-area-inset-bottom,0px)] bg-[rgb(8,24,22)] border-t border-white/10 p-4 flex items-center justify-between z-30">
          <div>
            <p className="text-white/40 text-xs">{items.length} منتج</p>
            <p className="text-[rgb(var(--color-secondary))] font-display font-800">{fmt(total)}</p>
          </div>
          <button onClick={() => setShowCheckout(true)} className="flex items-center gap-2 bg-primary text-[rgb(8,24,22)] font-bold px-5 py-3 rounded-2xl active:scale-95 transition-transform">
            <ShoppingCart size={17} /> إتمام الطلب عبر واتساب
          </button>
        </div>
      )}

      {assistant?.enabled !== false && (
        <StoreAssistant
          merchantId={merchantId}
          profile={profileRef}
          type={type}
          config={assistant}
          products={products || []}
          fmt={fmt}
          currencyLabel={getCurrency(currencyCode)?.label}
          onAdd={add}
          onCheckout={() => setShowCheckout(true)}
        />
      )}

      {showCheckout && (
        <div className="fixed inset-0 bg-black/50 z-40 flex items-end md:items-center justify-center" style={{ height: 'var(--visual-height, 100dvh)' }}>
          <div className="w-full md:max-w-sm bg-[rgb(14,34,31)] rounded-t-3xl md:rounded-3xl p-6 overflow-y-auto" style={{ maxHeight: 'calc(var(--visual-height, 100dvh) - 2rem)' }}>
            <div className="flex justify-between items-center mb-4">
              <h3 className="font-display font-800 text-white">بياناتك للتواصل</h3>
              <button onClick={() => setShowCheckout(false)}><X className="text-white/50" size={20} /></button>
            </div>
            <div className="flex flex-col gap-3">
              <input value={customerName} onChange={(e) => setCustomerName(e.target.value)} placeholder="اسمك" className="bg-white/5 rounded-xl px-4 py-3 text-white text-sm outline-none placeholder:text-white/30" />
              <input value={customerPhone} onChange={(e) => setCustomerPhone(e.target.value)} placeholder="رقم واتساب (مع رمز الدولة)" className="bg-white/5 rounded-xl px-4 py-3 text-white text-sm outline-none placeholder:text-white/30" />
              <div className="bg-white/5 rounded-xl p-3 text-white/50 text-xs">
                {items.length} منتج — الإجمالي {fmt(total)}
              </div>
              <button onClick={order} className="flex items-center justify-center gap-2 bg-primary text-[rgb(8,24,22)] font-bold py-3 rounded-xl mt-1 active:scale-95 transition-transform">
                <ShoppingCart size={17} /> إرسال الطلب عبر واتساب
              </button>
              {payAvailable && (
                <button onClick={payOnline} disabled={paying} className="flex items-center justify-center gap-2 border border-primary/40 text-primary font-bold py-3 rounded-xl active:scale-95 transition-transform disabled:opacity-50">
                  {paying ? <Loader2 className="animate-spin" size={17} /> : <CreditCard size={17} />}
                  {paying ? 'جارِ التحويل…' : 'ادفع الآن إلكترونياً'}
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

function payErrorText(err) {
  const code = err?.code
  const map = {
    NO_CONNECTION: 'لم يتم تفعيل الدفع الإلكتروني لهذا المتجر بعد.',
    UNSUPPORTED: 'وسيلة الدفع لا تدعم هذه العملة حالياً.',
  }
  return map[code] || 'تعذّر بدء عملية الدفع، حاول مرة أخرى.'
}

function ProductCard({ p, onAdd, qty, accent, fmt }) {
  const [failed, setFailed] = useState(false)
  return (
    <div className="card-surface rounded-2xl p-3">
      {!p.imageUrl || failed ? (
        <div className="w-full aspect-square rounded-xl bg-gradient-to-br from-primary/20 to-white/5 flex items-center justify-center text-white/30 font-display font-800 text-lg">
          {p.name?.[0] || '؟'}
        </div>
      ) : (
        <img src={p.imageUrl} alt={p.name} onError={() => setFailed(true)} className="w-full aspect-square object-cover rounded-xl" />
      )}
      <p className="text-white font-bold text-sm mt-2 truncate">{p.name}</p>
      {(p.attr1 || p.attr2) && (
        <p className="text-white/35 text-[11px] truncate">{[p.attr1, p.attr2].filter(Boolean).join(' • ')}</p>
      )}
      <p className="font-display font-800 text-sm" style={{ color: accent }}>{fmt(p.price)}</p>
      <button onClick={onAdd} className="w-full mt-2 bg-white/10 text-white text-xs font-bold py-2 rounded-lg active:scale-95 transition-transform">
        {qty ? `أضيف (${qty})` : 'أضف للطلب'}
      </button>
    </div>
  )
}
