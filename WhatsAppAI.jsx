import { useEffect, useMemo, useState } from 'react'
import {
  Bot, Wand2, Loader2, MessageCircle, Megaphone, ScrollText, Settings2, Info,
  Wallet, FileText, ShoppingCart, Receipt, CreditCard, Tag, UserCheck, Sparkles,
  CheckCircle2, AlertTriangle, Clock, Phone, LineChart, Search,
} from 'lucide-react'
import { db } from '../lib/db'
import { ai } from '../lib/ai'
import { useLive, useLiveShared } from '../lib/useLive'
import { useMerchantAccess } from '../hooks/useMerchant'
import { useShopProfile } from '../hooks/useShopProfile'
import { formatMoney } from '../currency'
import WhatsAppAiModal from '../components/WhatsAppAiModal'
import { PROVIDER_TYPES } from '../hooks/whatsappProvider'
import {
  MESSAGE_TYPES, TONES, LANGUAGES, getWaSettings, saveWaSettings, getWaAccount,
  saveWaAccount, generateMessage, storeContext, openInWhatsApp, logAiAction, saveDraft,
} from '../hooks/useWhatsappAI'

const DAYS = [
  { key: 'sun', label: 'أحد' }, { key: 'mon', label: 'اثنين' }, { key: 'tue', label: 'ثلاثاء' },
  { key: 'wed', label: 'أربعاء' }, { key: 'thu', label: 'خميس' }, { key: 'fri', label: 'جمعة' }, { key: 'sat', label: 'سبت' },
]

const QUICK_ACTIONS = [
  { type: 'debt_reminder', label: 'تذكير دين', icon: Wallet },
  { type: 'statement', label: 'كشف حساب', icon: FileText },
  { type: 'order_confirm', label: 'تأكيد طلب', icon: ShoppingCart },
  { type: 'invoice', label: 'فاتورة', icon: Receipt },
  { type: 'payment_notice', label: 'إشعار دفع', icon: CreditCard },
  { type: 'product_offer', label: 'عرض منتج', icon: Tag },
  { type: 'followup', label: 'متابعة عميل', icon: UserCheck },
  { type: 'custom', label: 'رسالة مخصصة', icon: Sparkles },
]

export default function WhatsAppAI() {
  const { merchantId } = useMerchantAccess()
  const [tab, setTab] = useState('quick')
  const [account, setAccount] = useState(null)

  useEffect(() => { if (merchantId) getWaAccount(merchantId).then(setAccount) }, [merchantId])

  const TABS = [
    { key: 'quick', label: 'إجراءات سريعة', icon: MessageCircle },
    { key: 'campaigns', label: 'الحملات', icon: Megaphone },
    { key: 'insights', label: 'رؤى الأعمال', icon: LineChart },
    { key: 'activity', label: 'سجل النشاط', icon: ScrollText },
    { key: 'settings', label: 'الإعدادات', icon: Settings2 },
  ]

  return (
    <div className="px-5 max-w-5xl mx-auto w-full pb-10">
      <header className="pt-4 pb-4">
        <h1 className="font-display font-900 text-2xl text-white flex items-center gap-2">
          <Bot className="text-primary" size={22} /> WhatsApp AI
        </h1>
        <p className="text-white/40 text-sm mt-1">
          مساعد يكتب رسائل واتساب من بيانات متجرك الحقيقية، ثم يفتح واتساب على جهازك برقم العميل والنص جاهزاً — وتضغط أنت إرسال.
        </p>
      </header>

      <div className="card-surface rounded-2xl p-4 mb-5 flex items-start gap-2.5">
        <Info size={16} className="text-primary shrink-0 mt-0.5" />
        <p className="text-white/50 text-xs leading-relaxed">
          هذا مساعد إرسال أحادي الاتجاه: لا يستقبل رسائل العملاء، ولا يعرض محادثات، ولا يرد نيابة عنك. ردود عملائك تصل إلى واتساب هاتفك مباشرة خارج التطبيق.
        </p>
      </div>

      {account && account.status !== 'active' && tab !== 'settings' && (
        <button onClick={() => setTab('settings')} className="w-full text-right rounded-2xl p-4 mb-5 bg-[rgb(var(--color-secondary))]/10 border border-[rgb(var(--color-secondary))]/25 flex items-center gap-2 text-[rgb(var(--color-secondary))] text-sm font-bold">
          <Phone size={16} /> أضف رقم واتساب متجرك من الإعدادات ليعمل المساعد بالكامل.
        </button>
      )}

      <div className="flex gap-2 mb-5 overflow-x-auto pb-1">
        {TABS.map((t) => {
          const Icon = t.icon
          return (
            <button key={t.key} onClick={() => setTab(t.key)}
              className={`shrink-0 flex items-center gap-1.5 px-3.5 py-2 rounded-full text-xs font-bold transition-colors ${tab === t.key ? 'bg-primary text-[rgb(8,24,22)]' : 'bg-white/5 text-white/50'}`}>
              <Icon size={13} /> {t.label}
            </button>
          )
        })}
      </div>

      {tab === 'quick' && <QuickTab merchantId={merchantId} />}
      {tab === 'campaigns' && <CampaignsTab merchantId={merchantId} account={account} />}
      {tab === 'insights' && <InsightsTab merchantId={merchantId} />}
      {tab === 'activity' && <ActivityTab />}
      {tab === 'settings' && <SettingsTab merchantId={merchantId} account={account} onAccount={setAccount} />}
    </div>
  )
}

// ───────────────────────── حقائق حقيقية لكل عميل ─────────────────────────

function buildFacts({ customer, txns, lastOrder, product, money }) {
  const own = (txns || []).filter((t) => t.customerId === customer.id && !t.deleted)
  const paid = own.filter((t) => t.type === 'payment')
  const lastPay = paid.sort((a, b) => new Date(b.date) - new Date(a.date))[0]
  const lastTxn = [...own].sort((a, b) => new Date(b.date) - new Date(a.date))[0]
  const lines = [
    `اسم العميل: ${customer.name}`,
    `الرصيد المستحق حالياً: ${money(customer.balance || 0)}`,
    `عدد الحركات المسجلة: ${own.length}`,
    lastTxn ? `آخر عملية: ${money(lastTxn.amount)} بتاريخ ${new Date(lastTxn.date).toLocaleDateString('ar')}` : 'آخر عملية: لا يوجد',
    lastPay ? `آخر دفعة: ${money(lastPay.amount)} بتاريخ ${new Date(lastPay.date).toLocaleDateString('ar')}` : 'آخر دفعة: لا يوجد',
  ]
  if (lastOrder) {
    const items = (lastOrder.items || []).map((i) => `${i.name} × ${i.qty || 1}`).join('، ')
    lines.push(`آخر طلب: ${items || '—'} — الإجمالي ${money(lastOrder.total || 0)} بتاريخ ${new Date(lastOrder.createdAt).toLocaleDateString('ar')}`)
  } else {
    lines.push('آخر طلب: لا يوجد طلب مسجّل')
  }
  if (product) lines.push(`المنتج المقصود: ${product.name} — السعر ${money(product.price)}${product.stock != null ? ` — المتوفر بالمخزون: ${product.stock}` : ''}`)
  return lines.join('\n')
}

// ───────────────────────── إجراءات سريعة ─────────────────────────

function QuickTab({ merchantId }) {
  const { profile } = useShopProfile(merchantId)
  const money = (n) => formatMoney(n, profile?.currency)
  // أحدث العملاء فقط للقائمة الافتراضية؛ البحث يصل إلى بقية العملاء من الخادم
  const { data: recentCustomers } = useLive('customers', { limit: 50 })
  const [query, setQuery] = useState('')
  const [results, setResults] = useState(null)
  const [searching, setSearching] = useState(false)
  const [selected, setSelected] = useState(null)
  const [productId, setProductId] = useState('')
  const [modal, setModal] = useState(null)
  const [lastOrder, setLastOrder] = useState(null)

  const customer = selected
  const customerId = selected?.id || ''
  // حركات العميل المختار فقط — حتى لا تُقتطع بياناته ضمن سقف القراءة العام
  const { data: txns } = useLive('debt_transactions', { filters: { customerId: customerId || '__none__' }, limit: 500 })
  const { data: products } = useLiveShared('products', { filters: { merchantId }, limit: 500 })
  const product = (products || []).find((p) => p.id === productId)

  // بحث في كل عملاء المتجر على الخادم — لا يقتصر على ما هو محمّل في الجهاز
  useEffect(() => {
    const q = query.trim()
    if (q.length < 2) { setResults(null); setSearching(false); return undefined }
    let cancelled = false
    setSearching(true)
    const timer = setTimeout(() => {
      db.search('customers', q, { fields: ['name', 'phone'], limit: 30 })
        .then((rows) => { if (!cancelled) setResults((rows || []).filter((c) => !c.archived)) })
        .catch(() => { if (!cancelled) setResults([]) })
        .finally(() => { if (!cancelled) setSearching(false) })
    }, 300)
    return () => { cancelled = true; clearTimeout(timer) }
  }, [query])

  const options = results !== null
    ? results
    : (recentCustomers || []).filter((c) => !c.archived)

  // آخر طلب لهذا العميل فقط — استعلام موجّه بدل تحميل كل طلبات المتجر.
  useEffect(() => {
    let cancelled = false
    setLastOrder(null)
    if (!customer || !merchantId) return undefined
    const digits = String(customer.phone || '').replace(/\D/g, '')
    ;(async () => {
      const [byPhone, byName] = await Promise.all([
        digits.length >= 6
          ? db.searchShared('orders', digits.slice(-9), { fields: ['customerPhone'], limit: 10 }).catch(() => [])
          : Promise.resolve([]),
        customer.name
          ? db.selectShared('orders', { merchantId, customerName: customer.name }, { order: '-createdAt', limit: 1 }).catch(() => [])
          : Promise.resolve([]),
      ])
      const all = [...(byPhone || []).filter((o) => o.merchantId === merchantId), ...(byName || [])]
      const latest = all.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))[0] || null
      if (!cancelled) setLastOrder(latest)
    })()
    return () => { cancelled = true }
  }, [customer?.id, customer?.phone, customer?.name, merchantId])

  return (
    <div className="card-surface rounded-2xl p-5">
      <p className="text-white/40 text-xs mb-3">اختر عميلاً حقيقياً من قائمتك، ثم نوع الرسالة — يقرأ المساعد رصيده وحركاته وطلباته الفعلية.</p>
      <div className="grid md:grid-cols-2 gap-3 mb-3">
        <div>
          {customer ? (
            <div className="bg-white/5 rounded-xl px-4 py-2.5 flex items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="text-white text-sm font-bold truncate">{customer.name}</p>
                <p className="text-white/40 text-[11px] truncate">{customer.phone || 'بلا رقم'} · رصيد {money(customer.balance || 0)}</p>
              </div>
              <button onClick={() => { setSelected(null); setQuery('') }}
                className="shrink-0 text-[11px] font-bold text-primary px-2.5 py-1.5 rounded-lg bg-primary/10">تغيير</button>
            </div>
          ) : (
            <>
              <div className="relative">
                <Search size={15} className="absolute right-3 top-1/2 -translate-y-1/2 text-white/30" />
                <input value={query} onChange={(e) => setQuery(e.target.value)}
                  placeholder="ابحث باسم العميل أو رقمه…"
                  className="w-full bg-white/5 rounded-xl pr-9 pl-4 py-3 text-white text-sm outline-none placeholder:text-white/25" />
              </div>
              <div className="mt-2 max-h-56 overflow-y-auto rounded-xl border border-white/10 divide-y divide-white/5">
                {searching && (
                  <p className="text-white/30 text-[11px] p-3 flex items-center gap-2"><Loader2 size={12} className="animate-spin" /> جارٍ البحث…</p>
                )}
                {!searching && options.length === 0 && (
                  <p className="text-white/30 text-[11px] p-3">
                    {results !== null ? 'لا يوجد عميل بهذا الاسم أو الرقم.' : 'لا يوجد عملاء بعد.'}
                  </p>
                )}
                {!searching && options.map((c) => (
                  <button key={c.id} onClick={() => { setSelected(c); setQuery(''); setResults(null) }}
                    className="w-full text-right px-3 py-2.5 hover:bg-white/5 flex items-center justify-between gap-2">
                    <span className="min-w-0">
                      <span className="block text-white text-[13px] font-bold truncate">{c.name}</span>
                      <span className="block text-white/35 text-[11px] truncate">{c.phone || 'بلا رقم'}</span>
                    </span>
                    <span className="shrink-0 text-[11px] font-bold text-white/50">{money(c.balance || 0)}</span>
                  </button>
                ))}
              </div>
              {results === null && (
                <p className="text-white/25 text-[10px] mt-1.5">تُعرض أحدث ٥٠ عميلاً — اكتب حرفين للبحث في كل عملائك.</p>
              )}
            </>
          )}
        </div>
        <select value={productId} onChange={(e) => setProductId(e.target.value)} className="bg-white/5 rounded-xl px-4 py-3 text-white text-sm outline-none">
          <option value="" className="bg-[rgb(14,34,31)]">منتج مرتبط (اختياري)</option>
          {(products || []).map((p) => <option key={p.id} value={p.id} className="bg-[rgb(14,34,31)]">{p.name} — {money(p.price)}</option>)}
        </select>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
        {QUICK_ACTIONS.map((a) => {
          const Icon = a.icon
          return (
            <button key={a.type} disabled={!customer} onClick={() => setModal(a.type)}
              className="card-surface rounded-2xl py-3.5 px-2 text-[11px] font-bold text-white/70 flex flex-col items-center gap-1.5 disabled:opacity-30 active:scale-95 transition-transform">
              <Icon size={17} className="text-primary" /> {a.label}
            </button>
          )
        })}
      </div>
      {!customer && <p className="text-white/30 text-[11px] mt-3 text-center">اختر عميلاً لتفعيل الإجراءات.</p>}

      {modal && customer && (
        <WhatsAppAiModal
          customer={customer}
          defaultType={modal}
          facts={buildFacts({ customer, txns, lastOrder, product, money })}
          onClose={() => setModal(null)}
        />
      )}
    </div>
  )
}

// ───────────────────────── الحملات ─────────────────────────

const AUDIENCES = [
  { id: 'inactive', label: 'لم يشتروا منذ فترة' },
  { id: 'bought_product', label: 'اشتروا منتجاً معيناً' },
  { id: 'debtors', label: 'عليهم دين مستحق' },
]

function CampaignsTab({ merchantId, account }) {
  const { profile, currency } = useShopProfile(merchantId)
  const money = (n) => formatMoney(n, profile?.currency)
  // كل العملاء (لا أول ١٠٠٠ فقط) — وإلا فشريحة الحملة تُسقط بصمت بقية العملاء.
  const [customers, setCustomers] = useState([])
  useEffect(() => {
    let cancelled = false
    db.selectAll('customers', {}, { max: 20000 })
      .then((rows) => { if (!cancelled) setCustomers(rows || []) })
      .catch(() => { if (!cancelled) setCustomers([]) })
    return () => { cancelled = true }
  }, [merchantId])
  const { data: products } = useLiveShared('products', { filters: { merchantId }, limit: 500 })
  const { data: campaigns } = useLive('whatsapp_campaigns')
  const [orders, setOrders] = useState([])
  const [loadingAudience, setLoadingAudience] = useState(false)
  const [settings, setSettings] = useState(null)
  const [audience, setAudience] = useState('inactive')
  const [days, setDays] = useState(60)
  const [productId, setProductId] = useState('')
  const [offer, setOffer] = useState('')
  const [draft, setDraft] = useState('')
  const [busy, setBusy] = useState(false)
  const [opened, setOpened] = useState([])
  const [campaignId, setCampaignId] = useState(null)
  const [err, setErr] = useState('')

  useEffect(() => { getWaSettings().then(setSettings) }, [])

  // طلبات المتجر تُحمّل عند الحاجة فقط (شرائح الجمهور)، ومحدودة بنافذة
  // الأيام المطلوبة فقط — بدل سحب تاريخ الطلبات كله إلى الجهاز.
  useEffect(() => {
    if (!merchantId || audience === 'debtors') { setOrders([]); return undefined }
    let cancelled = false
    setLoadingAudience(true)
    const cutoffIso = new Date(Date.now() - Math.max(1, days) * 86400000).toISOString()
    db.selectAllShared('orders', { merchantId, createdAt: { gte: cutoffIso } }, { max: 20000 })
      .then((rows) => { if (!cancelled) setOrders(rows || []) })
      .catch(() => { if (!cancelled) setOrders([]) })
      .finally(() => { if (!cancelled) setLoadingAudience(false) })
    return () => { cancelled = true }
  }, [merchantId, audience, days])

  const product = (products || []).find((p) => p.id === productId)

  const recipients = useMemo(() => {
    const list = (customers || []).filter((c) => !c.archived && c.phone)
    const cutoff = Date.now() - days * 86400000
    if (audience === 'debtors') return list.filter((c) => Number(c.balance || 0) > 0)
    const phoneOf = (p) => String(p || '').replace(/\D/g, '')
    if (audience === 'bought_product') {
      if (!product) return []
      const buyers = new Set(
        (orders || [])
          .filter((o) => new Date(o.createdAt).getTime() >= cutoff && (o.items || []).some((i) => i.name === product.name))
          .map((o) => phoneOf(o.customerPhone)),
      )
      return list.filter((c) => buyers.has(phoneOf(c.phone)))
    }
    // inactive: no order within the window
    const recent = new Set(
      (orders || []).filter((o) => new Date(o.createdAt).getTime() >= cutoff).map((o) => phoneOf(o.customerPhone)),
    )
    return list.filter((c) => !recent.has(phoneOf(c.phone)))
  }, [customers, orders, audience, days, product])

  async function generate() {
    setBusy(true); setErr('')
    try {
      const label = AUDIENCES.find((a) => a.id === audience)?.label
      const facts = [
        `شريحة الجمهور: ${label}${audience !== 'debtors' ? ` خلال آخر ${days} يوم` : ''}`,
        `عدد العملاء المطابقين: ${recipients.length}`,
        product ? `المنتج: ${product.name} — السعر ${money(product.price)}` : '',
        offer ? `العرض الذي حدده التاجر: ${offer}` : 'لا يوجد عرض محدد — لا تخترع خصماً أو عرضاً.',
        'الرسالة عامة لعدة عملاء: لا تذكر رصيداً أو مبلغاً خاصاً بعميل واحد.',
      ].filter(Boolean).join('\n')
      const text = await generateMessage({
        tenantId: merchantId,
        messageType: 'marketing',
        tone: settings?.tone || 'friendly',
        language: settings?.language || 'ar',
        facts,
        context: storeContext({ profile, settings, currencyLabel: currency?.label }),
        customerName: '',
      })
      setDraft(text)
      setOpened([])
      const c = await db.insert('whatsapp_campaigns', {
        tenantId: merchantId,
        whatsapp_account_id: account?.whatsapp_account_id || null,
        provider_type: 'native',
        name: `${label}${product ? ` — ${product.name}` : ''}`,
        audience_rule: { audience, days, productId: productId || null },
        audience_count: recipients.length,
        message_content: text,
        opened_count: 0,
        status: 'prepared',
        created_at: new Date().toISOString(),
      })
      setCampaignId(c?.id || c)
    } catch (e) {
      setErr(e?.message || 'تعذّر توليد رسالة الحملة')
    } finally { setBusy(false) }
  }

  function openFor(c) {
    const text = `مرحباً ${c.name}،\n${draft}`
    try {
      openInWhatsApp({ tenantId: merchantId, account, settings, customer: c, messageType: 'marketing', content: text })
      const next = [...new Set([...opened, c.id])]
      setOpened(next)
      if (campaignId) db.update('whatsapp_campaigns', campaignId, { opened_count: next.length, status: 'in_progress' }).catch(() => {})
      saveDraft({ tenantId: merchantId, customerId: c.id, customerName: c.name, phone: c.phone, messageType: 'marketing', content: text, tone: settings?.tone, language: settings?.language }).catch(() => {})
    } catch (e) { setErr(e.message) }
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="card-surface rounded-2xl p-5">
        <p className="text-white/40 text-xs mb-3">حدّد شريحة العملاء، ثم يكتب المساعد رسالة واحدة، وتفتح واتساب لكل عميل على حدة وتضغط إرسال بنفسك.</p>
        <div className="grid md:grid-cols-2 gap-3 mb-3">
          <select value={audience} onChange={(e) => { setAudience(e.target.value); setDraft('') }} className="bg-white/5 rounded-xl px-4 py-3 text-white text-sm outline-none">
            {AUDIENCES.map((a) => <option key={a.id} value={a.id} className="bg-[rgb(14,34,31)]">{a.label}</option>)}
          </select>
          {audience !== 'debtors' && (
            <select value={days} onChange={(e) => setDays(parseInt(e.target.value, 10))} className="bg-white/5 rounded-xl px-4 py-3 text-white text-sm outline-none">
              {[30, 60, 90, 180, 365].map((d) => <option key={d} value={d} className="bg-[rgb(14,34,31)]">خلال آخر {d} يوم</option>)}
            </select>
          )}
        </div>
        {audience === 'bought_product' && (
          <select value={productId} onChange={(e) => { setProductId(e.target.value); setDraft('') }} className="w-full bg-white/5 rounded-xl px-4 py-3 text-white text-sm outline-none mb-3">
            <option value="" className="bg-[rgb(14,34,31)]">اختر المنتج…</option>
            {(products || []).map((p) => <option key={p.id} value={p.id} className="bg-[rgb(14,34,31)]">{p.name}</option>)}
          </select>
        )}
        <input value={offer} onChange={(e) => setOffer(e.target.value)} placeholder="تفاصيل العرض (اختياري) — مثال: خصم 15٪ هذا الأسبوع" className="w-full bg-white/5 rounded-xl px-4 py-3 text-white text-sm outline-none placeholder:text-white/30 mb-3" />

        <p className="text-white/40 text-xs mb-3 flex items-center gap-1.5">
          {loadingAudience && <Loader2 size={12} className="animate-spin text-primary" />}
          الجمهور المطابق: <span className="text-primary font-bold">{loadingAudience ? '…' : recipients.length}</span> عميل لديهم رقم واتساب.
        </p>

        <button onClick={generate} disabled={busy || loadingAudience || recipients.length === 0} className="w-full flex items-center justify-center gap-2 bg-primary/15 text-primary font-bold py-2.5 rounded-xl disabled:opacity-40 text-sm">
          {busy ? <Loader2 className="animate-spin" size={15} /> : <Wand2 size={15} />} توليد رسالة الحملة
        </button>
        {err && <p className="text-red-300 text-xs flex items-center gap-1 mt-2"><AlertTriangle size={13} /> {err}</p>}
      </div>

      {draft && (
        <div className="card-surface rounded-2xl p-5">
          <p className="text-white/40 text-[11px] font-bold mb-1.5">معاينة الرسالة (تُرسل مسبوقة باسم كل عميل):</p>
          <textarea value={draft} onChange={(e) => setDraft(e.target.value)} rows={6} className="w-full bg-white/5 rounded-xl px-4 py-3 text-white text-sm outline-none resize-none mb-3" />
          <p className="text-white/40 text-xs mb-2">فُتحت لـ {opened.length} من {recipients.length}</p>
          <div className="flex flex-col gap-2 max-h-96 overflow-y-auto">
            {recipients.map((c) => (
              <div key={c.id} className="flex items-center justify-between gap-2 bg-white/5 rounded-xl px-3 py-2">
                <div className="min-w-0">
                  <p className="text-white text-sm font-bold truncate">{c.name}</p>
                  <p className="text-white/30 text-[11px]">{c.phone}</p>
                </div>
                <button onClick={() => openFor(c)} className={`shrink-0 text-[11px] font-bold px-3 py-1.5 rounded-lg flex items-center gap-1 ${opened.includes(c.id) ? 'bg-white/10 text-white/50' : 'bg-primary text-[rgb(8,24,22)]'}`}>
                  {opened.includes(c.id) ? <CheckCircle2 size={12} /> : <MessageCircle size={12} />} {opened.includes(c.id) ? 'فُتحت' : 'فتح واتساب'}
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {(campaigns || []).length > 0 && (
        <div className="card-surface rounded-2xl p-5">
          <p className="text-white/60 text-xs font-bold mb-3">حملات سابقة</p>
          <div className="flex flex-col gap-2">
            {[...campaigns].sort((a, b) => new Date(b.created_at) - new Date(a.created_at)).slice(0, 10).map((c) => (
              <div key={c.id} className="bg-white/5 rounded-xl px-3 py-2">
                <p className="text-white text-sm font-bold">{c.name}</p>
                <p className="text-white/30 text-[11px]">{c.audience_count} عميل · فُتحت {c.opened_count || 0} · {new Date(c.created_at).toLocaleString('ar')}</p>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}

// ───────────────────────── رؤى الأعمال ─────────────────────────

function InsightsTab({ merchantId }) {
  const { profile, currency } = useShopProfile(merchantId)
  const money = (n) => formatMoney(n, profile?.currency)
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [stats, setStats] = useState(null)
  const [top, setTop] = useState([])

  // كل الأرقام تُحسب في الخادم — تبقى صحيحة مهما كبر عدد العملاء أو الطلبات.
  useEffect(() => {
    if (!merchantId) return undefined
    let cancelled = false
    const cutoff = new Date(Date.now() - 60 * 86400000).toISOString()
    ;(async () => {
      const [debtorCount, due, totalCustomers, activeCustomers, orderCount, recentOrders] = await Promise.all([
        db.count('customers', { balance: { gt: 0 } }).catch(() => 0),
        db.sum('customers', 'balance', { balance: { gt: 0 } }).catch(() => 0),
        db.count('customers').catch(() => 0),
        db.count('customers', { lastTxnAt: { gte: cutoff } }).catch(() => 0),
        db.countShared('orders', { merchantId }).catch(() => 0),
        db.selectShared('orders', { merchantId }, { order: '-createdAt', limit: 300 }).catch(() => []),
      ])
      if (cancelled) return
      const counts = {}
      ;(recentOrders || []).forEach((o) => (o.items || []).forEach((i) => { counts[i.name] = (counts[i.name] || 0) + (i.qty || 1) }))
      setTop(Object.entries(counts).sort((a, b) => b[1] - a[1]).slice(0, 5))
      setStats({
        debtors: debtorCount || 0,
        totalDue: due || 0,
        inactive: Math.max(0, (totalCustomers || 0) - (activeCustomers || 0)),
        orders: orderCount || 0,
        products: Object.keys(counts).length,
      })
    })()
    return () => { cancelled = true }
  }, [merchantId])

  const debtors = stats?.debtors ?? 0
  const totalDue = stats?.totalDue ?? 0
  const inactive = stats?.inactive ?? 0

  async function analyze() {
    setBusy(true)
    try {
      const facts = [
        `عملاء عليهم دين: ${debtors} بإجمالي ${money(totalDue)}`,
        `عملاء بلا حركة منذ 60 يوماً أو أكثر: ${inactive}`,
        `عدد الطلبات المسجلة: ${stats?.orders ?? 0}`,
        `أكثر المنتجات مبيعاً (آخر 300 طلب): ${top.map(([n, q]) => `${n} (${q})`).join('، ') || 'لا يوجد'}`,
      ].join('\n')
      const { text: out } = await ai.run(
        `أنت مستشار أعمال لمتجر صغير. بناءً على هذه الأرقام الحقيقية فقط (لا تخترع أرقاماً)، اقترح 5 إجراءات عملية قصيرة خلال الأسبوعين القادمين: متابعة المتأخرين، إعادة تنشيط غير النشطين، فرص إعادة الشراء، والديون التي تحتاج متابعة عاجلة.\n\n${facts}`,
      )
      setText(String(out || '').trim())
      await logAiAction({ tenantId: merchantId, action: 'business_insights', reason: 'تحليل بيانات التاجر واقتراح إجراءات', dataUsed: facts, result: 'success', status: 'completed' })
    } catch {
      await logAiAction({ tenantId: merchantId, action: 'business_insights', reason: 'تعذّر التحليل', dataUsed: '', result: 'failure', status: 'error' })
    } finally { setBusy(false) }
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <Card label="عملاء متأخرون" value={stats ? debtors : '…'} />
        <Card label="إجمالي المستحق" value={stats ? money(totalDue) : '…'} />
        <Card label="غير نشطين" value={stats ? inactive : '…'} />
        <Card label="الطلبات المسجلة" value={stats ? stats.orders : '…'} />
      </div>
      {top.length > 0 && (
        <div className="card-surface rounded-2xl p-4">
          <p className="text-white/60 text-xs font-bold mb-2">المنتجات الأهم (آخر 300 طلب)</p>
          {top.map(([n, q]) => (
            <div key={n} className="flex justify-between text-xs py-0.5">
              <span className="text-white/70">{n}</span><span className="text-primary font-bold">{q} قطعة</span>
            </div>
          ))}
        </div>
      )}
      <button onClick={analyze} disabled={busy || !stats} className="w-full flex items-center justify-center gap-2 bg-primary/15 text-primary font-bold py-2.5 rounded-xl disabled:opacity-40 text-sm">
        {busy ? <Loader2 className="animate-spin" size={15} /> : <Wand2 size={15} />} توليد اقتراحات الذكاء الاصطناعي
      </button>
      {text && <div className="card-surface rounded-2xl p-4"><p className="text-white/85 text-sm whitespace-pre-line leading-relaxed">{text}</p></div>}
      <p className="text-white/25 text-[11px] text-center">{currency?.label}</p>
    </div>
  )
}

function Card({ label, value }) {
  return (
    <div className="card-surface rounded-2xl p-4 text-center">
      <p className="text-xl font-display font-900 text-[rgb(var(--color-secondary))]">{value}</p>
      <p className="text-white/40 text-[11px] mt-1">{label}</p>
    </div>
  )
}

// ───────────────────────── سجل النشاط ─────────────────────────

function ActivityTab() {
  const { data: logs } = useLive('whatsapp_activity_logs')
  const { data: drafts } = useLive('whatsapp_message_drafts')
  const { data: actions } = useLive('aiActions')
  const [sub, setSub] = useState('logs')

  const sortedLogs = [...(logs || [])].sort((a, b) => new Date(b.created_at || b.createdAt) - new Date(a.created_at || a.createdAt))
  const sortedDrafts = [...(drafts || [])].sort((a, b) => new Date(b.created_at || b.createdAt) - new Date(a.created_at || a.createdAt))
  const sortedActions = [...(actions || [])].sort((a, b) => new Date(b.timestamp || b.createdAt) - new Date(a.timestamp || a.createdAt))

  const TABS = [
    { id: 'logs', label: `الرسائل المجهّزة (${sortedLogs.length})` },
    { id: 'drafts', label: `المسودات (${sortedDrafts.length})` },
    { id: 'audit', label: `تدقيق AI (${sortedActions.length})` },
  ]

  return (
    <div>
      <div className="flex gap-2 mb-4">
        {TABS.map((t) => (
          <button key={t.id} onClick={() => setSub(t.id)} className={`flex-1 py-2 rounded-xl text-[11px] font-bold ${sub === t.id ? 'bg-primary text-[rgb(8,24,22)]' : 'bg-white/5 text-white/50'}`}>{t.label}</button>
        ))}
      </div>

      {sub === 'logs' && (
        sortedLogs.length === 0 ? <Empty text="لا يوجد نشاط بعد." /> : (
          <div className="flex flex-col gap-2">
            {sortedLogs.map((m) => (
              <div key={m.id} className="card-surface rounded-xl p-3">
                <div className="flex justify-between items-start gap-2">
                  <div className="min-w-0">
                    <p className="text-white text-sm font-bold truncate">{m.customer_name || m.phone_number || 'عميل'}</p>
                    <p className="text-white/30 text-[11px]">{MESSAGE_TYPES[m.message_type] || m.message_type} · {new Date(m.created_at || m.createdAt).toLocaleString('ar')}</p>
                  </div>
                  <span className="shrink-0 text-[10px] font-bold px-2 py-0.5 rounded-full bg-primary/20 text-primary">
                    {m.status === 'opened' ? 'فُتحت في واتساب' : m.status === 'prepared' ? 'جاهزة' : 'مسودة'}
                  </span>
                </div>
                <p className="text-white/50 text-xs mt-2 whitespace-pre-line line-clamp-3">{m.message_content}</p>
              </div>
            ))}
          </div>
        )
      )}

      {sub === 'drafts' && (
        sortedDrafts.length === 0 ? <Empty text="لا توجد مسودات بعد." /> : (
          <div className="flex flex-col gap-2">
            {sortedDrafts.map((d) => (
              <div key={d.id} className="card-surface rounded-xl p-3">
                <p className="text-white text-sm font-bold">{d.customer_name || 'عميل'} — {MESSAGE_TYPES[d.message_type] || d.message_type}</p>
                <p className="text-white/30 text-[11px]">{TONES[d.tone] || ''} · {LANGUAGES[d.language] || ''} · {new Date(d.created_at || d.createdAt).toLocaleString('ar')}</p>
                <p className="text-white/50 text-xs mt-2 whitespace-pre-line line-clamp-3">{d.message_content}</p>
              </div>
            ))}
          </div>
        )
      )}

      {sub === 'audit' && (
        sortedActions.length === 0 ? <Empty text="لا يوجد إجراءات مسجّلة بعد." /> : (
          <div className="flex flex-col gap-2">
            {sortedActions.map((a) => (
              <div key={a.id} className="card-surface rounded-xl p-3">
                <div className="flex justify-between items-start gap-2">
                  <p className="text-white text-sm font-bold">{a.reason}</p>
                  <span className={`shrink-0 text-[10px] font-bold px-2 py-0.5 rounded-full ${a.result === 'success' ? 'bg-primary/20 text-primary' : 'bg-red-500/20 text-red-300'}`}>{a.result}</span>
                </div>
                <p className="text-white/30 text-[11px] mt-1">{new Date(a.timestamp || a.createdAt).toLocaleString('ar')}</p>
              </div>
            ))}
          </div>
        )
      )}
    </div>
  )
}

function Empty({ text }) {
  return <p className="text-white/30 text-sm text-center py-10">{text}</p>
}

// ───────────────────────── الإعدادات ─────────────────────────

function SettingsTab({ merchantId, account, onAccount }) {
  const [settings, setSettings] = useState(null)
  const [phone, setPhone] = useState('')
  const [saving, setSaving] = useState(false)
  const [msg, setMsg] = useState(null)

  useEffect(() => { getWaSettings().then(setSettings) }, [])
  useEffect(() => { setPhone(account?.phone_number || '') }, [account])

  async function save() {
    setSaving(true); setMsg(null)
    try {
      const acc = await saveWaAccount(merchantId, phone)
      onAccount?.(acc)
      const { agentEnabled, openMode, tone, language, description, policies, workHours } = settings
      await saveWaSettings(merchantId, { agentEnabled, openMode, tone, language, description, policies, workHours })
      setMsg({ ok: true, text: 'تم حفظ الإعدادات' })
    } catch (e) {
      setMsg({ ok: false, text: e.message || 'تعذّر الحفظ' })
    } finally { setSaving(false) }
  }

  if (!settings) return <Empty text="جارِ التحميل…" />

  function toggleDay(d) {
    const days = settings.workHours.days.includes(d) ? settings.workHours.days.filter((x) => x !== d) : [...settings.workHours.days, d]
    setSettings({ ...settings, workHours: { ...settings.workHours, days } })
  }

  return (
    <div className="flex flex-col gap-5">
      <div className="card-surface rounded-2xl p-5">
        <div className="flex items-center gap-2 mb-1">
          <Phone size={17} className="text-primary" />
          <h3 className="text-white font-bold">رقم واتساب متجرك</h3>
        </div>
        <p className="text-white/40 text-xs leading-relaxed mb-3">
          الرسائل تُفتح من هذا الرقم على جهازك (واتساب أو واتساب الأعمال). لا نخزّن أي كلمة مرور أو جلسة واتساب.
        </p>
        <input value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="مثال: 9677xxxxxxx (بصيغة دولية بدون +)"
          className="w-full bg-white/5 rounded-xl px-4 py-3 text-white text-sm outline-none placeholder:text-white/30 mb-3" />
        <div className="grid grid-cols-2 gap-2">
          {[{ id: 'auto', label: 'فتح تلقائي (wa.me)' }, { id: 'app', label: 'تطبيق واتساب المثبّت' }].map((m) => (
            <button key={m.id} onClick={() => setSettings({ ...settings, openMode: m.id })}
              className={`py-2.5 rounded-xl text-xs font-bold ${settings.openMode === m.id ? 'bg-primary text-[rgb(8,24,22)]' : 'bg-white/5 text-white/50'}`}>{m.label}</button>
          ))}
        </div>
        <div className="mt-4 pt-3 border-t border-white/10 text-[11px] text-white/40 space-y-1">
          <p>معرّف الحساب: <span className="text-white/60">{account?.whatsapp_account_id || '—'}</span></p>
          <p>الحالة: <span className={account?.status === 'active' ? 'text-primary' : 'text-white/60'}>{account?.status === 'active' ? 'جاهز' : 'بانتظار إضافة الرقم'}</span></p>
          <p>مزوّد الإرسال: <span className="text-white/60">{PROVIDER_TYPES.native.label}</span></p>
          <p className="text-white/30">{PROVIDER_TYPES.cloud_api.label}: {PROVIDER_TYPES.cloud_api.note}</p>
        </div>
      </div>

      <div className="card-surface rounded-2xl p-5">
        <h3 className="text-white font-bold mb-3">أسلوب الرسائل ولغتها</h3>
        <div className="grid grid-cols-2 gap-2 mb-3">
          {Object.entries(TONES).map(([k, v]) => (
            <button key={k} onClick={() => setSettings({ ...settings, tone: k })}
              className={`py-2.5 rounded-xl text-xs font-bold ${settings.tone === k ? 'bg-primary text-[rgb(8,24,22)]' : 'bg-white/5 text-white/50'}`}>{v}</button>
          ))}
        </div>
        <div className="grid grid-cols-2 gap-2">
          {Object.entries(LANGUAGES).map(([k, v]) => (
            <button key={k} onClick={() => setSettings({ ...settings, language: k })}
              className={`py-2.5 rounded-xl text-xs font-bold ${settings.language === k ? 'bg-[rgb(var(--color-secondary))] text-[rgb(8,24,22)]' : 'bg-white/5 text-white/50'}`}>{v}</button>
          ))}
        </div>
      </div>

      <div className="card-surface rounded-2xl p-5">
        <div className="flex items-center gap-2 mb-3">
          <Clock size={17} className="text-primary" />
          <h3 className="text-white font-bold">ساعات العمل</h3>
        </div>
        <div className="flex gap-2 mb-3">
          <input type="time" value={settings.workHours.start} onChange={(e) => setSettings({ ...settings, workHours: { ...settings.workHours, start: e.target.value } })} className="flex-1 bg-white/5 rounded-xl px-4 py-2.5 text-white text-sm outline-none" />
          <input type="time" value={settings.workHours.end} onChange={(e) => setSettings({ ...settings, workHours: { ...settings.workHours, end: e.target.value } })} className="flex-1 bg-white/5 rounded-xl px-4 py-2.5 text-white text-sm outline-none" />
        </div>
        <div className="flex gap-1.5 flex-wrap">
          {DAYS.map((d) => (
            <button key={d.key} onClick={() => toggleDay(d.key)}
              className={`px-3 py-1.5 rounded-full text-[11px] font-bold ${settings.workHours.days.includes(d.key) ? 'bg-primary text-[rgb(8,24,22)]' : 'bg-white/5 text-white/40'}`}>{d.label}</button>
          ))}
        </div>
        <p className="text-white/30 text-[11px] mt-3">تُستخدم كسياق عند صياغة الرسائل (وقت الرد المتوقع، مواعيد الاستلام).</p>
      </div>

      <div className="card-surface rounded-2xl p-5">
        <h3 className="text-white font-bold mb-3">بيانات المتجر وسياساته</h3>
        <div className="flex flex-col gap-3">
          <textarea value={settings.description} onChange={(e) => setSettings({ ...settings, description: e.target.value })} rows={2} placeholder="وصف قصير عن المتجر ونشاطه" className="bg-white/5 rounded-xl px-4 py-3 text-white text-sm outline-none placeholder:text-white/30 resize-none" />
          <textarea value={settings.policies.shipping} onChange={(e) => setSettings({ ...settings, policies: { ...settings.policies, shipping: e.target.value } })} rows={2} placeholder="سياسة الشحن" className="bg-white/5 rounded-xl px-4 py-3 text-white text-sm outline-none placeholder:text-white/30 resize-none" />
          <textarea value={settings.policies.returns} onChange={(e) => setSettings({ ...settings, policies: { ...settings.policies, returns: e.target.value } })} rows={2} placeholder="سياسة الاستبدال والاسترجاع" className="bg-white/5 rounded-xl px-4 py-3 text-white text-sm outline-none placeholder:text-white/30 resize-none" />
          <textarea value={settings.policies.payment} onChange={(e) => setSettings({ ...settings, policies: { ...settings.policies, payment: e.target.value } })} rows={2} placeholder="سياسة الدفع" className="bg-white/5 rounded-xl px-4 py-3 text-white text-sm outline-none placeholder:text-white/30 resize-none" />
        </div>
      </div>

      {msg && (
        <p className={`text-xs flex items-center gap-1 ${msg.ok ? 'text-primary' : 'text-red-300'}`}>
          {msg.ok ? <CheckCircle2 size={13} /> : <AlertTriangle size={13} />} {msg.text}
        </p>
      )}

      <button onClick={save} disabled={saving} className="bg-primary text-[rgb(8,24,22)] font-bold py-3 rounded-xl active:scale-95 transition-transform disabled:opacity-50 flex items-center justify-center gap-2">
        {saving && <Loader2 className="animate-spin" size={16} />} حفظ الإعدادات
      </button>
    </div>
  )
}
