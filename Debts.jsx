import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  Plus, Wallet, X, CheckCircle2, AlertTriangle, Search, ChevronLeft, ChevronRight,
  Archive, ArchiveRestore, Trash2, Loader2, SlidersHorizontal, ClipboardList, Bot,
} from 'lucide-react'
import WhatsAppAiModal from '../components/WhatsAppAiModal'
import { db } from '../lib/db'
import { useOffline, useOfflineShared, useOutboxStatus } from '../lib/useOffline'
import { useNetwork } from '../hooks/useNetwork'
import { whatsapp } from '../lib/whatsapp'
import { useMerchantAccess } from '../hooks/useMerchant'
import { useCurrency } from '../hooks/useShopProfile'
import {
  createCustomer, validateCustomer, setArchived, removeCustomer, addTransaction,
  CUSTOMER_CATEGORIES, pendingBalanceDeltas,
} from '../hooks/ledgerService'

const PAGE_SIZE = 12

function parseQuickLine(line) {
  const m = line.match(/([\u0600-\u06FFa-zA-Z\s]+?)\s+(\d+(?:\.\d+)?)/)
  if (!m) return null
  return { name: m[1].replace(/^سجل\s*(على)?/i, '').trim(), amount: parseFloat(m[2]) }
}

const SORTS = [
  { id: 'balance', label: 'الرصيد' },
  { id: 'name', label: 'الاسم' },
  { id: 'lastTxn', label: 'آخر عملية' },
  { id: 'created', label: 'تاريخ الإنشاء' },
]

const FILTERS = [
  { id: 'all', label: 'الكل' },
  { id: 'active', label: 'نشط' },
  { id: 'inactive', label: 'متوقف' },
  { id: 'debt', label: 'عليه دين' },
  { id: 'clear', label: 'بدون دين' },
  { id: 'wholesale', label: 'جملة' },
  { id: 'retail', label: 'تجزئة' },
  { id: 'archived', label: 'المؤرشفون' },
]

export default function Debts() {
  const navigate = useNavigate()
  const { merchantId } = useMerchantAccess()
  const { fmt } = useCurrency(merchantId)
  const online = useNetwork()
  const outboxState = useOutboxStatus()
  const { data: rawCustomers, loading, stale } = useOffline('customers', { limit: 1000 })
  const { data: paymentLinks } = useOfflineShared('paymentLinks', { filters: { merchantId } })
  const [waAiCustomer, setWaAiCustomer] = useState(null)
  // روابط الدفع التي جرت معالجتها في هذه الجلسة — تمنع تطبيق الدفعة مرتين
  // قبل أن ينعكس تحديث "applied" في القراءة الحية.
  const appliedLinksRef = useRef(new Set())

  // نتائج البحث من الخادم: تُستخدم فقط حين يتجاوز عدد عملاء التاجر حدّ
  // القراءة المحمّل، حتى لا يصبح العميل رقم ١٠٠١ غير قابل للوصول.
  const [extraCustomers, setExtraCustomers] = useState([])
  const [serverTotals, setServerTotals] = useState(null)

  // الحركات المحفوظة محلياً (لم تُزامن بعد) تنعكس فوراً على أرصدة العملاء المعروضة.
  const customers = useMemo(() => {
    const deltas = pendingBalanceDeltas()
    const apply = (c) => (deltas[c.id]
      ? { ...c, balance: Math.round((Number(c.balance || 0) + deltas[c.id]) * 100) / 100 }
      : c)
    const base = (rawCustomers || []).map(apply)
    const seen = new Set(base.map((c) => c.id))
    const more = (extraCustomers || [])
      .filter((c) => c && c.id && !seen.has(c.id))
      .map(apply)
    return more.length ? [...base, ...more] : base
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rawCustomers, outboxState, extraCustomers])
  const [quick, setQuick] = useState('')
  const [showAdd, setShowAdd] = useState(false)
  const [busy, setBusy] = useState(false)
  const [toast, setToast] = useState(null)
  const [q, setQ] = useState('')
  const [sort, setSort] = useState('balance')
  const [filter, setFilter] = useState('all')
  const [page, setPage] = useState(1)
  const [sel, setSel] = useState([])
  const [confirmBulk, setConfirmBulk] = useState(null)
  const [showTools, setShowTools] = useState(false)

  // الإجماليات المعروضة تُحسب في الخادم — القائمة المحمّلة تُقتطع عند حدّ
  // قراءة، فكان «إجمالي المستحق» ينقص بصمت لدى كبار التجار.
  useEffect(() => {
    let cancelled = false
    ;(async () => {
      const [posAll, posArchived, all, archived, debtAll, debtArchived] = await Promise.all([
        db.sum('customers', 'balance', { balance: { gt: 0 } }).catch(() => null),
        db.sum('customers', 'balance', { balance: { gt: 0 }, archived: true }).catch(() => null),
        db.count('customers').catch(() => null),
        db.count('customers', { archived: true }).catch(() => null),
        db.count('customers', { balance: { gt: 0 } }).catch(() => null),
        db.count('customers', { balance: { gt: 0 }, archived: true }).catch(() => null),
      ])
      if (cancelled) return
      if ([posAll, all, debtAll].every((v) => v == null)) { setServerTotals(null); return }
      setServerTotals({
        owed: Math.max(0, Number(posAll || 0) - Number(posArchived || 0)),
        total: Math.max(0, Number(all || 0) - Number(archived || 0)),
        debtors: Math.max(0, Number(debtAll || 0) - Number(debtArchived || 0)),
      })
    })()
    return () => { cancelled = true }
  }, [rawCustomers?.length])

  const loadedCount = (rawCustomers || []).length
  const capped = serverTotals != null && serverTotals.total > loadedCount

  // بحث في الخادم عندما تكون القائمة المحلية مقتطعة — وإلا فالبحث المحلي كافٍ.
  useEffect(() => {
    const term = q.trim()
    if (!term || !capped) { setExtraCustomers([]); return undefined }
    let cancelled = false
    const timer = setTimeout(() => {
      db.search('customers', term, { fields: ['name', 'phone', 'address'], limit: 200 })
        .then((rows) => { if (!cancelled) setExtraCustomers(rows || []) })
        .catch(() => { if (!cancelled) setExtraCustomers([]) })
    }, 350)
    return () => { cancelled = true; clearTimeout(timer) }
  }, [q, capped])

  function notify(text, ok = true) {
    setToast({ text, ok })
    setTimeout(() => setToast(null), 3200)
  }

  // مطابقة الدفعات الإلكترونية الواردة عبر رابط الدفع (كما كانت).
  useEffect(() => {
    if (!online) return          // المطابقة تتم أونلاين فقط منعاً لأي ازدواج في تطبيق الدفعة
    if (!paymentLinks || !customers) return
    const pending = paymentLinks.filter((l) => l.paid && !l.applied && !appliedLinksRef.current.has(l.id))
    if (pending.length === 0) return
    ;(async () => {
      for (const link of pending) {
        const customer = customers.find((c) => c.id === link.customerId)
        if (!customer) continue
        if (appliedLinksRef.current.has(link.id)) continue
        appliedLinksRef.current.add(link.id)
        try {
          await addTransaction(customer, {
            type: 'payment',
            amount: Number(link.amount || 0),
            note: 'دفعة إلكترونية',
          })
          await db.updateShared('paymentLinks', link.id, { applied: true })
          notify(`دفع إلكتروني من ${customer.name} بمبلغ ${fmt(link.amount)}`)
          if (customer.phone) {
            const { connected } = await whatsapp.isConnected().catch(() => ({ connected: false }))
            if (connected) {
              whatsapp.send({
                to: customer.phone,
                text: `مرحباً ${customer.name}، تم استلام دفعتك الإلكترونية بمبلغ ${fmt(link.amount)}. شكراً لك 🌿`,
                idempotencyKey: `receipt-online-${link.id}`,
              }).catch((e) => notify(`تعذّر إرسال إيصال واتساب لـ ${customer.name}: ${e?.code || e?.message || 'خطأ'}`, false))
            }
          }
        } catch {
          appliedLinksRef.current.delete(link.id) // لم تُطبّق فعلاً — يُعاد المحاولة لاحقاً
        }
      }
    })()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [paymentLinks, customers])

  const filtered = useMemo(() => {
    let list = [...(customers || [])]
    if (filter === 'archived') list = list.filter((c) => c.archived)
    else list = list.filter((c) => !c.archived)

    if (filter === 'active') list = list.filter((c) => (c.status || 'active') === 'active')
    if (filter === 'inactive') list = list.filter((c) => c.status === 'inactive')
    if (filter === 'debt') list = list.filter((c) => Number(c.balance || 0) > 0)
    if (filter === 'clear') list = list.filter((c) => Number(c.balance || 0) <= 0)
    if (filter === 'wholesale') list = list.filter((c) => c.category === 'wholesale')
    if (filter === 'retail') list = list.filter((c) => (c.category || 'retail') === 'retail')

    const term = q.trim().toLowerCase()
    if (term) {
      list = list.filter((c) =>
        (c.name || '').toLowerCase().includes(term) ||
        (c.phone || '').includes(term) ||
        (c.address || '').toLowerCase().includes(term))
    }

    list.sort((a, b) => {
      if (sort === 'name') return (a.name || '').localeCompare(b.name || '', 'ar')
      if (sort === 'lastTxn') return new Date(b.lastTxnAt || 0) - new Date(a.lastTxnAt || 0)
      if (sort === 'created') return new Date(b.createdAt || 0) - new Date(a.createdAt || 0)
      return Number(b.balance || 0) - Number(a.balance || 0)
    })
    return list
  }, [customers, q, sort, filter])

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE))
  const safePage = Math.min(page, totalPages)
  const pageItems = filtered.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE)

  useEffect(() => { setPage(1) }, [q, sort, filter])

  const totalOutstanding = (customers || [])
    .filter((c) => !c.archived)
    .reduce((s, c) => s + Math.max(0, Number(c.balance || 0)), 0)
  const shownOutstanding = serverTotals ? serverTotals.owed : totalOutstanding
  const shownCustomers = serverTotals ? serverTotals.total : (customers || []).filter((c) => !c.archived).length
  const shownDebtors = serverTotals ? serverTotals.debtors : (customers || []).filter((c) => !c.archived && Number(c.balance || 0) > 0).length

  function toggleSel(id) {
    setSel((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]))
  }

  async function quickAdd() {
    const parsed = parseQuickLine(quick)
    if (!parsed || !parsed.name || !parsed.amount) {
      notify('اكتب بصيغة: سجل على [اسم] [مبلغ]', false)
      return
    }
    setBusy(true)
    try {
      let customer = (customers || []).find((c) => (c.name || '').trim() === parsed.name)
      if (!customer) customer = await createCustomer({ name: parsed.name })
      await addTransaction(customer, { type: 'charge', amount: parsed.amount, note: quick })
      notify(`تم تسجيل ${fmt(parsed.amount)} على ${parsed.name}`)
      setQuick('')
    } catch (e) {
      notify(e.message || 'تعذّر التسجيل', false)
    } finally { setBusy(false) }
  }

  async function runBulk(action) {
    setBusy(true)
    try {
      const targets = (customers || []).filter((c) => sel.includes(c.id))
      for (const c of targets) {
        if (action === 'archive') await setArchived(c, true)
        else if (action === 'restore') await setArchived(c, false)
        else if (action === 'delete') await removeCustomer(c)
      }
      notify(`تم تنفيذ العملية على ${targets.length} عميل`)
      setSel([])
      setConfirmBulk(null)
    } catch (e) {
      notify(e.message || 'تعذّر تنفيذ العملية الجماعية', false)
    } finally { setBusy(false) }
  }

  return (
    <div className="px-5 max-w-6xl mx-auto w-full">
      <header className="pt-4 pb-4">
        <h1 className="font-display font-900 text-2xl text-white flex items-center gap-2">
          <Wallet className="text-primary" size={22} /> إدارة الديون
        </h1>
        <p className="text-white/40 text-sm mt-1">دفتر حسابات متكامل: عملاء، حركات، كشوف حساب، وتحديث فوري للأرصدة.</p>
        {(!online || stale) && (
          <p className="text-white/50 text-[11px] mt-2 bg-white/5 rounded-xl px-3 py-2">
            وضع غير متصل — تظهر آخر بيانات مُزامنة. يمكنك إضافة عملاء وديون ودفعات وستُزامن تلقائياً.
          </p>
        )}
      </header>

      <div className="grid grid-cols-3 gap-3 mb-5">
        <Stat label="إجمالي المستحق" value={fmt(shownOutstanding)} accent />
        <Stat label="عدد العملاء" value={shownCustomers} />
        <Stat label="عليهم دين" value={shownDebtors} />
      </div>

      {capped && (
        <p className="text-white/40 text-[11px] mb-3 bg-white/5 rounded-xl px-3 py-2">
          تُعرض {loadedCount} من {serverTotals.total} عميل. الإجماليات أعلاه كاملة، والبحث يصل إلى بقية العملاء تلقائياً.
        </p>
      )}

      <div className="card-surface rounded-2xl p-3 mb-3 flex gap-2">
        <input
          value={quick}
          onChange={(e) => setQuick(e.target.value)}
          placeholder="سجل على أحمد 50"
          className="flex-1 bg-transparent outline-none text-white text-sm placeholder:text-white/30 px-2"
        />
        <button
          onClick={quickAdd}
          disabled={busy}
          className="bg-primary text-[rgb(8,24,22)] font-bold px-4 py-2 rounded-xl text-sm active:scale-95 transition-transform disabled:opacity-50 flex items-center gap-1"
        >
          {busy && <Loader2 size={14} className="animate-spin" />} تسجيل
        </button>
      </div>

      <div className="flex gap-2 mb-3">
        <div className="flex-1 card-surface rounded-2xl px-3 flex items-center gap-2">
          <Search size={16} className="text-white/30" />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="ابحث بالاسم أو الرقم أو العنوان…"
            className="flex-1 bg-transparent outline-none text-white text-sm py-2.5 placeholder:text-white/30"
          />
        </div>
        <button
          onClick={() => setShowTools((v) => !v)}
          className={`px-3 rounded-2xl border text-sm flex items-center gap-1 transition-colors ${showTools ? 'bg-primary/15 border-primary/40 text-primary' : 'card-surface text-white/60'}`}
        >
          <SlidersHorizontal size={15} />
        </button>
        <button onClick={() => setShowAdd(true)} className="bg-primary text-[rgb(8,24,22)] font-bold px-4 rounded-2xl text-sm flex items-center gap-1 active:scale-95 transition-transform">
          <Plus size={16} /> <span className="hidden sm:inline">عميل جديد</span>
        </button>
      </div>

      {showTools && (
        <div className="card-surface rounded-2xl p-3 mb-3 rise-in">
          <p className="text-white/40 text-[11px] mb-2">التصفية</p>
          <div className="flex flex-wrap gap-1.5 mb-3">
            {FILTERS.map((f) => (
              <button
                key={f.id}
                onClick={() => setFilter(f.id)}
                className={`px-3 py-1.5 rounded-full text-xs transition-colors ${filter === f.id ? 'bg-primary text-[rgb(8,24,22)] font-bold' : 'bg-white/5 text-white/50'}`}
              >{f.label}</button>
            ))}
          </div>
          <p className="text-white/40 text-[11px] mb-2">الفرز حسب</p>
          <div className="flex flex-wrap gap-1.5">
            {SORTS.map((s) => (
              <button
                key={s.id}
                onClick={() => setSort(s.id)}
                className={`px-3 py-1.5 rounded-full text-xs transition-colors ${sort === s.id ? 'bg-[rgb(var(--color-secondary))] text-[rgb(8,24,22)] font-bold' : 'bg-white/5 text-white/50'}`}
              >{s.label}</button>
            ))}
          </div>
        </div>
      )}

      {sel.length > 0 && (
        <div className="card-surface rounded-2xl p-3 mb-3 flex items-center justify-between gap-2 rise-in">
          <span className="text-white text-sm font-bold">{sel.length} محدد</span>
          <div className="flex gap-2">
            <button onClick={() => runBulk('archive')} disabled={busy} className="text-xs bg-white/10 text-white px-3 py-1.5 rounded-lg flex items-center gap-1"><Archive size={13} /> أرشفة</button>
            <button onClick={() => runBulk('restore')} disabled={busy} className="text-xs bg-white/10 text-white px-3 py-1.5 rounded-lg flex items-center gap-1"><ArchiveRestore size={13} /> استعادة</button>
            <button onClick={() => setConfirmBulk('delete')} disabled={busy} className="text-xs bg-red-500/20 text-red-300 px-3 py-1.5 rounded-lg flex items-center gap-1"><Trash2 size={13} /> حذف</button>
            <button onClick={() => setSel([])} className="text-xs text-white/40 px-2">إلغاء</button>
          </div>
        </div>
      )}

      <div className="flex justify-between items-center mb-3">
        <h3 className="text-white/60 text-sm font-bold">العملاء ({filtered.length})</h3>
        {filtered.length > 0 && (
          <button onClick={() => setSel(sel.length === pageItems.length ? [] : pageItems.map((c) => c.id))} className="text-primary text-xs font-bold">
            {sel.length === pageItems.length && sel.length > 0 ? 'إلغاء التحديد' : 'تحديد الصفحة'}
          </button>
        )}
      </div>

      {loading ? (
        <p className="text-white/30 text-sm text-center py-10">جارِ التحميل…</p>
      ) : filtered.length === 0 ? (
        <div className="card-surface rounded-2xl py-12 text-center">
          <ClipboardList className="mx-auto text-white/20 mb-3" size={34} />
          <p className="text-white/40 text-sm">لا يوجد عملاء مطابقون. أضف أول دين من الأعلى.</p>
        </div>
      ) : (
        <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-3">
          {pageItems.map((c) => (
            <div key={c.id} className="card-surface rounded-2xl p-4 flex items-center gap-3 hover:bg-white/5 transition-colors rise-in">
              <input
                type="checkbox"
                checked={sel.includes(c.id)}
                onChange={() => toggleSel(c.id)}
                className="w-4 h-4 accent-[rgb(var(--color-primary))] shrink-0"
              />
              <button onClick={() => navigate(`/debts/${c.id}`)} className="flex-1 min-w-0 text-right flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-white font-bold truncate">{c.name}</p>
                  <p className="text-white/30 text-xs mt-0.5 truncate">{c.phone || 'بدون رقم واتساب'}</p>
                  <div className="flex gap-1 mt-1.5">
                    <Tag>{c.category === 'wholesale' ? 'جملة' : 'تجزئة'}</Tag>
                    {c.status === 'inactive' && <Tag muted>متوقف</Tag>}
                    {c.archived && <Tag muted>مؤرشف</Tag>}
                    {c._pending && <Tag muted>بانتظار المزامنة</Tag>}
                  </div>
                </div>
                <div className="text-left shrink-0">
                  <p className={`font-display font-900 ${Number(c.balance || 0) > 0 ? 'text-[rgb(var(--color-secondary))]' : 'text-primary'}`}>
                    {fmt(c.balance)}
                  </p>
                  <p className="text-white/30 text-[10px]">{Number(c.balance || 0) > 0 ? 'مستحق' : 'مسدد'}</p>
                </div>
              </button>
              <button
                onClick={() => setWaAiCustomer(c)}
                title="WhatsApp AI"
                className="shrink-0 w-9 h-9 rounded-xl bg-primary/15 text-primary flex items-center justify-center active:scale-95 transition-transform"
              >
                <Bot size={16} />
              </button>
            </div>
          ))}
        </div>
      )}

      {waAiCustomer && (
        <WhatsAppAiModal
          customer={waAiCustomer}
          defaultType={Number(waAiCustomer.balance || 0) > 0 ? 'debt_reminder' : 'followup'}
          facts={[
            `اسم العميل: ${waAiCustomer.name}`,
            `الرصيد المستحق حالياً: ${fmt(waAiCustomer.balance || 0)}`,
            `التصنيف: ${waAiCustomer.category === 'wholesale' ? 'جملة' : 'تجزئة'}`,
            waAiCustomer.address ? `العنوان: ${waAiCustomer.address}` : '',
          ].filter(Boolean).join('\n')}
          onClose={() => setWaAiCustomer(null)}
        />
      )}

      {totalPages > 1 && (
        <div className="flex items-center justify-center gap-3 mt-5">
          <button onClick={() => setPage((p) => Math.max(1, p - 1))} disabled={safePage === 1} className="card-surface rounded-xl p-2 text-white/60 disabled:opacity-30"><ChevronRight size={16} /></button>
          <span className="text-white/50 text-sm">{safePage} / {totalPages}</span>
          <button onClick={() => setPage((p) => Math.min(totalPages, p + 1))} disabled={safePage === totalPages} className="card-surface rounded-xl p-2 text-white/60 disabled:opacity-30"><ChevronLeft size={16} /></button>
        </div>
      )}

      {toast && (
        <div className={`fixed bottom-24 md:bottom-8 left-1/2 -translate-x-1/2 z-40 px-4 py-2.5 rounded-xl text-sm flex items-center gap-2 ${toast.ok ? 'bg-primary text-[rgb(8,24,22)]' : 'bg-red-500/90 text-white'}`}>
          {toast.ok ? <CheckCircle2 size={16} /> : <AlertTriangle size={16} />} {toast.text}
        </div>
      )}

      {showAdd && (
        <AddCustomerModal
          existing={customers || []}
          onClose={() => setShowAdd(false)}
          onSaved={(msg) => { notify(msg); setShowAdd(false) }}
        />
      )}

      {confirmBulk && (
        <ConfirmModal
          title="حذف العملاء المحددين"
          body={`سيتم حذف ${sel.length} عميل نهائياً. لا يمكن التراجع عن هذه الخطوة.`}
          confirmLabel="حذف نهائي"
          busy={busy}
          onCancel={() => setConfirmBulk(null)}
          onConfirm={() => runBulk('delete')}
        />
      )}
    </div>
  )
}

function Stat({ label, value, accent }) {
  return (
    <div className="card-surface rounded-2xl p-3 text-center">
      <p className="text-white/40 text-[11px] mb-1">{label}</p>
      <p className={`font-display font-900 text-lg ${accent ? 'text-[rgb(var(--color-secondary))]' : 'text-white'}`}>{value}</p>
    </div>
  )
}

function Tag({ children, muted }) {
  return <span className={`text-[10px] px-2 py-0.5 rounded-full ${muted ? 'bg-white/5 text-white/40' : 'bg-primary/15 text-primary'}`}>{children}</span>
}

export function ConfirmModal({ title, body, confirmLabel, onCancel, onConfirm, busy }) {
  return (
    <div className="fixed inset-0 bg-black/60 z-40 flex items-center justify-center p-6" style={{ height: 'var(--visual-height, 100dvh)' }}>
      <div className="w-full max-w-sm bg-[rgb(14,34,31)] rounded-3xl p-6">
        <h3 className="font-display font-800 text-white mb-2">{title}</h3>
        <p className="text-white/50 text-sm mb-5">{body}</p>
        <div className="flex gap-2">
          <button onClick={onCancel} className="flex-1 bg-white/10 text-white py-2.5 rounded-xl text-sm font-bold">إلغاء</button>
          <button onClick={onConfirm} disabled={busy} className="flex-1 bg-red-500 text-white py-2.5 rounded-xl text-sm font-bold flex items-center justify-center gap-1 disabled:opacity-50">
            {busy && <Loader2 size={14} className="animate-spin" />} {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  )
}

function AddCustomerModal({ onClose, onSaved, existing }) {
  const [f, setF] = useState({ name: '', phone: '', address: '', email: '', category: 'retail', notes: '', openingBalance: '' })
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value })

  async function save() {
    const v = validateCustomer(f, existing)
    if (v) return setErr(v)
    if (f.openingBalance && Number(f.openingBalance) < 0) return setErr('لا يمكن إدخال مبلغ سالب')
    setBusy(true); setErr('')
    try {
      await createCustomer(f)
      onSaved(`تمت إضافة ${f.name}`)
    } catch (e) {
      setErr(e.message || 'تعذّر الحفظ')
    } finally { setBusy(false) }
  }

  return (
    <div className="fixed inset-0 bg-black/50 z-40 flex items-end md:items-center justify-center" style={{ height: 'var(--visual-height, 100dvh)' }}>
      <div className="w-full md:max-w-sm bg-[rgb(14,34,31)] rounded-t-3xl md:rounded-3xl p-6 overflow-y-auto" style={{ maxHeight: 'calc(var(--visual-height, 100dvh) - 2rem)' }}>
        <div className="flex justify-between items-center mb-4">
          <h3 className="font-display font-800 text-white">عميل جديد</h3>
          <button onClick={onClose}><X className="text-white/50" size={20} /></button>
        </div>
        <div className="flex flex-col gap-3">
          <Field value={f.name} onChange={set('name')} placeholder="اسم العميل *" />
          <Field value={f.phone} onChange={set('phone')} placeholder="رقم واتساب (مع رمز الدولة)" />
          <Field value={f.address} onChange={set('address')} placeholder="العنوان" />
          <Field value={f.email} onChange={set('email')} placeholder="البريد الإلكتروني (اختياري)" />
          <div className="flex gap-2">
            {CUSTOMER_CATEGORIES.map((c) => (
              <button key={c.id} onClick={() => setF({ ...f, category: c.id })}
                className={`flex-1 py-2 rounded-xl text-sm ${f.category === c.id ? 'bg-primary text-[rgb(8,24,22)] font-bold' : 'bg-white/5 text-white/50'}`}>{c.label}</button>
            ))}
          </div>
          <Field value={f.openingBalance} onChange={set('openingBalance')} placeholder="رصيد افتتاحي (اختياري)" type="number" />
          <Field value={f.notes} onChange={set('notes')} placeholder="ملاحظات" />
          {err && <p className="text-red-300 text-xs flex items-center gap-1"><AlertTriangle size={13} /> {err}</p>}
          <button onClick={save} disabled={busy} className="bg-primary text-[rgb(8,24,22)] font-bold py-3 rounded-xl mt-1 active:scale-95 transition-transform flex items-center justify-center gap-2 disabled:opacity-50">
            {busy && <Loader2 size={15} className="animate-spin" />} حفظ
          </button>
        </div>
      </div>
    </div>
  )
}

export function Field({ value, onChange, placeholder, type = 'text' }) {
  return (
    <input
      value={value}
      onChange={onChange}
      type={type}
      placeholder={placeholder}
      className="bg-white/5 rounded-xl px-4 py-3 text-white text-sm outline-none placeholder:text-white/30 w-full"
    />
  )
}
