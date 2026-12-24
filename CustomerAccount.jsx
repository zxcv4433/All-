import { useMemo, useRef, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import {
  ArrowRight, Plus, X, CheckCircle2, AlertTriangle, Loader2, Printer, FileText,
  Sheet, Send, Mail, Pencil, Trash2, RotateCcw, Archive, ArchiveRestore, History, CreditCard, Bot,
} from 'lucide-react'
import WhatsAppAiModal from '../components/WhatsAppAiModal'
import { db } from '../lib/db'
import { useOffline } from '../lib/useOffline'
import { useNetwork } from '../hooks/useNetwork'
import { share } from '../lib/share'
import { email as mailer } from '../lib/email'
import { print } from '../lib/print'
import { docs } from '../lib/docs'
import { download } from '../lib/download'
import { useMerchantAccess } from '../hooks/useMerchant'
import { useCurrency } from '../hooks/useShopProfile'
import {
  TX_TYPES, CUSTOMER_CATEGORIES, txLabel, summarize, buildLedger, addTransaction,
  editTransaction, softDeleteTransaction, restoreTransaction, updateCustomer,
  setArchived, setStatus, removeCustomer, validateCustomer,
} from '../hooks/ledgerService'
import { ConfirmModal, Field } from './Debts'

function fmtDate(d) {
  if (!d) return '—'
  try {
    return new Date(d).toLocaleString('ar', { year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })
  } catch { return String(d) }
}
function fmtDay(d) {
  if (!d) return '—'
  try { return new Date(d).toLocaleDateString('ar', { year: 'numeric', month: '2-digit', day: '2-digit' }) } catch { return String(d) }
}

export default function CustomerAccount() {
  const { id } = useParams()
  const navigate = useNavigate()
  const { merchantId } = useMerchantAccess()
  const { fmt, currencyCode, currency } = useCurrency(merchantId)
  const online = useNetwork()
  const { data: customers, loading, stale } = useOffline('customers', { limit: 1000 })
  const { data: allTxns } = useOffline('debt_transactions', { filters: { customerId: id }, limit: 500 })
  const { data: activity } = useOffline('ledger_activity', { filters: { customerId: id }, limit: 200 })

  const [busy, setBusy] = useState(false)
  const [toast, setToast] = useState(null)
  const [showTx, setShowTx] = useState(null)      // 'new' أو حركة للتعديل
  const [showEdit, setShowEdit] = useState(false)
  const [confirm, setConfirm] = useState(null)
  const [showDeleted, setShowDeleted] = useState(false)
  const [tab, setTab] = useState('ledger')
  const [showWaAi, setShowWaAi] = useState(false)
  const sheetRef = useRef(null)

  const customer = (customers || []).find((c) => c.id === id)
  const txns = useMemo(() => (allTxns || []).filter((t) => t.customerId === id), [allTxns, id])
  const s = useMemo(() => summarize(txns), [txns])
  const ledger = useMemo(() => buildLedger(txns), [txns])
  const deletedTxns = txns.filter((t) => t.deleted)

  function notify(text, ok = true) {
    setToast({ text, ok })
    setTimeout(() => setToast(null), 3200)
  }

  if (loading) return <p className="text-white/30 text-sm text-center py-16">جارِ التحميل…</p>
  if (!customer) {
    return (
      <div className="px-5 max-w-2xl mx-auto pt-8 text-center">
        <p className="text-white/40 text-sm mb-4">لم يُعثر على هذا العميل.</p>
        <button onClick={() => navigate('/debts')} className="text-primary font-bold text-sm">العودة لقائمة العملاء</button>
      </div>
    )
  }

  async function saveTx(form) {
    setBusy(true)
    try {
      if (showTx === 'new') {
        await addTransaction(customer, form)
        notify(`تم تسجيل ${txLabel(form.type)} بمبلغ ${fmt(form.amount)}`)
      } else {
        await editTransaction(showTx, form)
        notify('تم تعديل العملية')
      }
      setShowTx(null)
    } catch (e) {
      notify(e.message || 'تعذّر الحفظ', false)
    } finally { setBusy(false) }
  }

  async function doDeleteTx(t) {
    setBusy(true)
    try { await softDeleteTransaction(t); notify('تم حذف العملية (يمكن استرجاعها)') }
    catch (e) { notify(e.message || 'تعذّر الحذف', false) }
    finally { setBusy(false); setConfirm(null) }
  }

  async function doRestoreTx(t) {
    setBusy(true)
    try { await restoreTransaction(t); notify('تم استرجاع العملية') }
    catch (e) { notify(e.message || 'تعذّر الاسترجاع', false) }
    finally { setBusy(false) }
  }

  const statementText = `مرحباً ${customer.name}،\nكشف حسابك:\nإجمالي الديون: ${fmt(s.totalDebt)}\nإجمالي المدفوع: ${fmt(s.totalPaid)}\nالمتبقي: ${fmt(s.balance)}\nعدد العمليات: ${s.count}\nآخر دفعة: ${s.lastPayment ? `${fmt(s.lastPayment.amount)} بتاريخ ${fmtDay(s.lastPayment.date)}` : 'لا يوجد'}`

  async function exportPdf() {
    setBusy(true)
    try {
      const file = await docs.pdfFromElement(sheetRef, { filename: `كشف-${customer.name}.pdf`, title: `كشف حساب ${customer.name}` })
      await download.saveFile(file, `كشف-${customer.name}.pdf`)
      notify('تم تجهيز ملف PDF')
    } catch (e) { notify(e.message || 'تعذّر إنشاء PDF', false) }
    finally { setBusy(false) }
  }

  async function exportExcel() {
    setBusy(true)
    try {
      const file = await docs.xlsx({
        sheets: [{
          name: 'كشف الحساب',
          columns: [
            { header: 'التاريخ', key: 'date', width: 22 },
            { header: 'نوع العملية', key: 'type', width: 16 },
            { header: 'الوصف', key: 'note', width: 30 },
            { header: `مدين (${currencyCode})`, key: 'debit', width: 14 },
            { header: `دائن (${currencyCode})`, key: 'credit', width: 14 },
            { header: `الرصيد (${currencyCode})`, key: 'balance', width: 16 },
            { header: 'المستخدم', key: 'user', width: 18 },
          ],
          rows: ledger.map((t) => ({
            date: fmtDate(t.date), type: txLabel(t.type), note: t.note || '',
            debit: t.debit || '', credit: t.credit || '', balance: t.runningBalance, user: t.user || '',
          })),
        }],
      }, { filename: `كشف-${customer.name}.xlsx` })
      await download.saveFile(file, `كشف-${customer.name}.xlsx`)
      notify('تم تجهيز ملف Excel')
    } catch (e) { notify(e.message || 'تعذّر إنشاء Excel', false) }
    finally { setBusy(false) }
  }

  async function sendEmail() {
    if (!customer.email) return notify('أضف بريد العميل الإلكتروني أولاً', false)
    setBusy(true)
    try {
      await mailer.send({ to: customer.email, subject: `كشف حسابك — ${customer.name}`, body: statementText })
      notify('تم إرسال كشف الحساب بالبريد')
    } catch (e) { notify(e.message || 'تعذّر إرسال البريد', false) }
    finally { setBusy(false) }
  }

  async function sendPaymentLink() {
    if (!customer.phone) return notify('أضف رقم واتساب للعميل أولاً', false)
    if (s.balance <= 0) return notify('لا يوجد مبلغ مستحق على هذا العميل', false)
    if (!online) return notify('إنشاء رابط الدفع يحتاج اتصالاً بالإنترنت', false)
    setBusy(true)
    try {
      const linkId = `pl-${customer.id}-${Date.now()}`
      await db.insertShared('paymentLinks', {
        customerId: customer.id, customerName: customer.name, amount: s.balance,
        currency: currencyCode, paid: false, applied: false, merchantId,
        createdAt: new Date().toISOString(),
      }, linkId, { groupId: 'key:paymentLinks', visibleTo: 'public' })
      const base = (import.meta.env.VITE_APP_URL || window.location.origin).replace(/\/$/, '')
      share.whatsapp(customer.phone, `مرحباً ${customer.name}، يمكنك سداد رصيدك البالغ ${fmt(s.balance)} إلكترونياً من هنا:\n${base}/#/pay/${linkId}`)
    } catch (e) {
      notify(e?.message || 'تعذّر إنشاء رابط الدفع', false)
    } finally { setBusy(false) }
  }

  return (
    <div className="px-5 max-w-5xl mx-auto w-full pb-10">
      <header className="pt-4 pb-4 flex items-start justify-between gap-3">
        <div className="min-w-0">
          <button onClick={() => navigate('/debts')} className="text-white/40 text-xs flex items-center gap-1 mb-2">
            <ArrowRight size={14} /> العملاء
          </button>
          <h1 className="font-display font-900 text-2xl text-white truncate">{customer.name}</h1>
          <p className="text-white/40 text-sm mt-0.5">{customer.phone || 'بدون رقم'} · {customer.category === 'wholesale' ? 'جملة' : 'تجزئة'} · {customer.status === 'inactive' ? 'متوقف' : 'نشط'}</p>
        </div>
        <button onClick={() => setShowEdit(true)} className="card-surface rounded-xl p-2.5 text-white/60 shrink-0"><Pencil size={16} /></button>
      </header>

      {(!online || stale) && (
        <p className="text-white/50 text-[11px] mb-3 bg-white/5 rounded-xl px-3 py-2">
          وضع غير متصل — يمكنك تسجيل دين أو دفعة وستُحفظ على الجهاز ثم تُزامن تلقائياً. تعديل أو حذف العمليات والتصدير والإرسال تحتاج اتصالاً.
        </p>
      )}

      <div className="card-surface rounded-2xl p-4 mb-4 rise-in">
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-3">
          <Metric label="إجمالي الديون" value={fmt(s.totalDebt)} tone="secondary" />
          <Metric label="إجمالي المدفوعات" value={fmt(s.totalPaid)} tone="primary" />
          <Metric label="المتبقي" value={fmt(s.balance)} tone={s.balance > 0 ? 'secondary' : 'primary'} big />
          <Metric label="عدد العمليات" value={s.count} />
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-[11px] text-white/40 border-t border-white/10 pt-3">
          <p>آخر عملية: <span className="text-white/70">{fmtDay(s.lastTxn?.date)}</span></p>
          <p>آخر دفعة: <span className="text-white/70">{s.lastPayment ? `${fmt(s.lastPayment.amount)} · ${fmtDay(s.lastPayment.date)}` : '—'}</span></p>
          <p>متوسط العملية: <span className="text-white/70">{fmt(s.avg)}</span></p>
          <p>المرتجعات: <span className="text-white/70">{fmt(s.totalReturns)}</span></p>
          <p>الخصومات: <span className="text-white/70">{fmt(s.totalDiscounts)}</span></p>
          <p>تاريخ الإنشاء: <span className="text-white/70">{fmtDay(customer.createdAt)}</span></p>
        </div>
        {(customer.address || customer.notes || customer.email) && (
          <div className="border-t border-white/10 mt-3 pt-3 text-[11px] text-white/40 space-y-1">
            {customer.address && <p>العنوان: <span className="text-white/70">{customer.address}</span></p>}
            {customer.email && <p>البريد: <span className="text-white/70">{customer.email}</span></p>}
            {customer.notes && <p>ملاحظات: <span className="text-white/70">{customer.notes}</span></p>}
          </div>
        )}
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 mb-4">
        <Action onClick={() => setShowTx('new')} primary icon={Plus} label="عملية جديدة" />
        <Action onClick={() => setShowWaAi(true)} icon={Bot} label="WhatsApp AI" />
        <Action onClick={() => share.whatsapp(customer.phone, statementText)} disabled={!customer.phone} icon={Send} label="كشف عبر واتساب" />
        <Action onClick={sendPaymentLink} icon={CreditCard} label="رابط دفع" />
        <Action onClick={() => print.printElement(sheetRef, { title: `كشف حساب ${customer.name}` })} icon={Printer} label="طباعة" />
        <Action onClick={exportPdf} icon={FileText} label="تصدير PDF" busy={busy} />
        <Action onClick={exportExcel} icon={Sheet} label="تصدير Excel" busy={busy} />
        <Action onClick={sendEmail} icon={Mail} label="إرسال بالبريد" disabled={!customer.email} />
        <Action onClick={() => setArchived(customer, !customer.archived).then(() => notify(customer.archived ? 'تمت الاستعادة' : 'تمت الأرشفة')).catch((e) => notify(e.message, false))} icon={customer.archived ? ArchiveRestore : Archive} label={customer.archived ? 'استعادة' : 'أرشفة'} />
        <Action onClick={() => setStatus(customer, customer.status === 'inactive' ? 'active' : 'inactive').then(() => notify('تم تحديث الحالة')).catch((e) => notify(e.message, false))} icon={RotateCcw} label={customer.status === 'inactive' ? 'تفعيل' : 'إيقاف'} />
      </div>

      <div className="flex gap-2 mb-3">
        {[{ id: 'ledger', label: 'كشف الحساب' }, { id: 'activity', label: 'سجل النشاط' }].map((t) => (
          <button key={t.id} onClick={() => setTab(t.id)}
            className={`px-4 py-2 rounded-xl text-sm transition-colors ${tab === t.id ? 'bg-primary text-[rgb(8,24,22)] font-bold' : 'card-surface text-white/50'}`}>{t.label}</button>
        ))}
      </div>

      {tab === 'ledger' ? (
        <div className="card-surface rounded-2xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm min-w-[620px]">
              <thead>
                <tr className="text-white/40 text-[11px] bg-white/5">
                  <th className="text-right p-3 font-normal">التاريخ</th>
                  <th className="text-right p-3 font-normal">النوع</th>
                  <th className="text-right p-3 font-normal">الوصف</th>
                  <th className="text-right p-3 font-normal">مدين ({currency.symbol})</th>
                  <th className="text-right p-3 font-normal">دائن ({currency.symbol})</th>
                  <th className="text-right p-3 font-normal">الرصيد ({currency.symbol})</th>
                  <th className="text-right p-3 font-normal">المستخدم</th>
                  <th className="p-3"></th>
                </tr>
              </thead>
              <tbody>
                {ledger.length === 0 && (
                  <tr><td colSpan={8} className="text-center text-white/30 text-xs py-8">لا توجد حركات بعد</td></tr>
                )}
                {[...ledger].reverse().map((t) => (
                  <tr key={t.id} className="border-t border-white/5">
                    <td className="p-3 text-white/50 text-xs whitespace-nowrap">{fmtDate(t.date)}</td>
                    <td className="p-3 text-white/80 text-xs whitespace-nowrap">{txLabel(t.type)}</td>
                    <td className="p-3 text-white/50 text-xs max-w-[180px] truncate">{t.note || '—'}</td>
                    <td className="p-3 text-[rgb(var(--color-secondary))] font-bold text-xs">{t.debit || ''}</td>
                    <td className="p-3 text-primary font-bold text-xs">{t.credit || ''}</td>
                    <td className="p-3 text-white font-bold text-xs">{t.runningBalance}</td>
                    <td className="p-3 text-white/30 text-[11px] whitespace-nowrap">{t.user || '—'}</td>
                    <td className="p-3">
                      <div className="flex gap-1">
                        <button onClick={() => setShowTx(t)} className="text-white/40 hover:text-white p-1"><Pencil size={13} /></button>
                        <button onClick={() => setConfirm(t)} className="text-red-300/60 hover:text-red-300 p-1"><Trash2 size={13} /></button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {deletedTxns.length > 0 && (
            <div className="border-t border-white/10 p-3">
              <button onClick={() => setShowDeleted((v) => !v)} className="text-white/40 text-xs flex items-center gap-1">
                <History size={13} /> عمليات محذوفة ({deletedTxns.length}) {showDeleted ? '▲' : '▼'}
              </button>
              {showDeleted && (
                <div className="mt-2 flex flex-col gap-2">
                  {deletedTxns.map((t) => (
                    <div key={t.id} className="flex justify-between items-center bg-white/5 rounded-lg px-3 py-2 text-xs">
                      <span className="text-white/40 line-through">{txLabel(t.type)} · {fmt(t.amount)} · {fmtDay(t.date)}</span>
                      <button onClick={() => doRestoreTx(t)} className="text-primary font-bold flex items-center gap-1"><RotateCcw size={12} /> استرجاع</button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      ) : (
        <div className="card-surface rounded-2xl p-3 flex flex-col gap-2">
          {(activity || []).length === 0 && <p className="text-white/30 text-xs text-center py-6">لا يوجد نشاط بعد</p>}
          {[...(activity || [])].sort((a, b) => new Date(b.at) - new Date(a.at)).map((a) => (
            <div key={a.id} className="flex justify-between items-center bg-white/5 rounded-lg px-3 py-2 text-xs">
              <div>
                <p className="text-white/80">{a.action}</p>
                <p className="text-white/30 text-[10px]">{a.details}</p>
              </div>
              <div className="text-left shrink-0">
                <p className="text-white/40 text-[10px]">{a.user}</p>
                <p className="text-white/25 text-[10px]">{fmtDate(a.at)}</p>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* ورقة الطباعة / PDF — نفس المحتوى للطباعة وللتصدير */}
      <div className="fixed -left-[10000px] top-0" aria-hidden>
        <div ref={sheetRef} dir="rtl" style={{ width: '760px', background: '#fff', color: '#111', padding: '28px', fontFamily: 'Tajawal, sans-serif' }}>
          <h1 style={{ fontSize: '22px', fontWeight: 800, marginBottom: '4px' }}>كشف حساب — {customer.name}</h1>
          <p style={{ fontSize: '12px', color: '#666', marginBottom: '16px' }}>
            {customer.phone || ''} {customer.address ? ` · ${customer.address}` : ''} · تاريخ الطباعة: {fmtDay(new Date().toISOString())}
          </p>
          <table style={{ width: '100%', fontSize: '12px', marginBottom: '16px', borderCollapse: 'collapse' }}>
            <tbody>
              <tr>
                <td style={{ border: '1px solid #ddd', padding: '6px' }}>إجمالي الديون: {fmt(s.totalDebt)}</td>
                <td style={{ border: '1px solid #ddd', padding: '6px' }}>إجمالي المدفوعات: {fmt(s.totalPaid)}</td>
                <td style={{ border: '1px solid #ddd', padding: '6px' }}>المتبقي: {fmt(s.balance)}</td>
                <td style={{ border: '1px solid #ddd', padding: '6px' }}>عدد العمليات: {s.count}</td>
              </tr>
            </tbody>
          </table>
          <table style={{ width: '100%', fontSize: '12px', borderCollapse: 'collapse' }}>
            <thead>
              <tr style={{ background: '#f3f3f3' }}>
                {['التاريخ', 'النوع', 'الوصف', `مدين (${currency.symbol})`, `دائن (${currency.symbol})`, `الرصيد (${currency.symbol})`, 'المستخدم'].map((h) => (
                  <th key={h} style={{ border: '1px solid #ddd', padding: '6px', textAlign: 'right' }}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {ledger.map((t) => (
                <tr key={t.id}>
                  <td style={{ border: '1px solid #ddd', padding: '6px' }}>{fmtDay(t.date)}</td>
                  <td style={{ border: '1px solid #ddd', padding: '6px' }}>{txLabel(t.type)}</td>
                  <td style={{ border: '1px solid #ddd', padding: '6px' }}>{t.note || ''}</td>
                  <td style={{ border: '1px solid #ddd', padding: '6px' }}>{t.debit || ''}</td>
                  <td style={{ border: '1px solid #ddd', padding: '6px' }}>{t.credit || ''}</td>
                  <td style={{ border: '1px solid #ddd', padding: '6px' }}>{t.runningBalance}</td>
                  <td style={{ border: '1px solid #ddd', padding: '6px' }}>{t.user || ''}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {toast && (
        <div className={`fixed bottom-24 md:bottom-8 left-1/2 -translate-x-1/2 z-40 px-4 py-2.5 rounded-xl text-sm flex items-center gap-2 ${toast.ok ? 'bg-primary text-[rgb(8,24,22)]' : 'bg-red-500/90 text-white'}`}>
          {toast.ok ? <CheckCircle2 size={16} /> : <AlertTriangle size={16} />} {toast.text}
        </div>
      )}

      {showWaAi && (
        <WhatsAppAiModal
          customer={customer}
          defaultType={s.balance > 0 ? 'debt_reminder' : 'statement'}
          facts={[
            `اسم العميل: ${customer.name}`,
            `إجمالي الديون: ${fmt(s.totalDebt)}`,
            `إجمالي المدفوعات: ${fmt(s.totalPaid)}`,
            `الرصيد المتبقي المستحق: ${fmt(s.balance)}`,
            `عدد العمليات: ${s.count}`,
            `آخر عملية: ${s.lastTxn ? `${fmt(s.lastTxn.amount)} بتاريخ ${fmtDay(s.lastTxn.date)}` : 'لا يوجد'}`,
            `آخر دفعة: ${s.lastPayment ? `${fmt(s.lastPayment.amount)} بتاريخ ${fmtDay(s.lastPayment.date)}` : 'لا يوجد'}`,
            `المرتجعات: ${fmt(s.totalReturns)} — الخصومات: ${fmt(s.totalDiscounts)}`,
            customer.address ? `عنوان العميل: ${customer.address}` : '',
          ].filter(Boolean).join('\n')}
          onClose={() => setShowWaAi(false)}
        />
      )}

      {showTx && (
        <TxModal
          initial={showTx === 'new' ? null : showTx}
          currency={currency}
          busy={busy}
          onClose={() => setShowTx(null)}
          onSave={saveTx}
        />
      )}

      {showEdit && (
        <EditCustomerModal
          customer={customer}
          all={customers || []}
          onClose={() => setShowEdit(false)}
          onSaved={(m) => { notify(m); setShowEdit(false) }}
          onDelete={() => { setShowEdit(false); setConfirm('customer') }}
        />
      )}

      {confirm === 'customer' && (
        <ConfirmModal
          title="حذف العميل"
          body={`سيتم حذف ${customer.name} نهائياً من قائمة العملاء. لا يمكن التراجع.`}
          confirmLabel="حذف نهائي"
          busy={busy}
          onCancel={() => setConfirm(null)}
          onConfirm={async () => {
            setBusy(true)
            try { await removeCustomer(customer); navigate('/debts') }
            catch (e) { notify(e.message || 'تعذّر الحذف', false); setBusy(false) }
          }}
        />
      )}
      {confirm && confirm !== 'customer' && (
        <ConfirmModal
          title="حذف العملية"
          body={`${txLabel(confirm.type)} بمبلغ ${fmt(confirm.amount)}. سيُعاد حساب الرصيد فوراً، ويمكنك استرجاع العملية لاحقاً.`}
          confirmLabel="حذف"
          busy={busy}
          onCancel={() => setConfirm(null)}
          onConfirm={() => doDeleteTx(confirm)}
        />
      )}
    </div>
  )
}

function Metric({ label, value, tone, big }) {
  const color = tone === 'secondary' ? 'text-[rgb(var(--color-secondary))]' : tone === 'primary' ? 'text-primary' : 'text-white'
  return (
    <div className="text-center">
      <p className="text-white/40 text-[11px] mb-1">{label}</p>
      <p className={`font-display font-900 ${big ? 'text-2xl' : 'text-lg'} ${color}`}>{value}</p>
    </div>
  )
}

function Action({ onClick, icon: Icon, label, primary, disabled, busy }) {
  return (
    <button
      onClick={onClick}
      disabled={disabled || busy}
      className={`rounded-2xl py-3 px-2 text-xs font-bold flex flex-col items-center gap-1.5 active:scale-95 transition-transform disabled:opacity-40 ${primary ? 'bg-primary text-[rgb(8,24,22)]' : 'card-surface text-white/70'}`}
    >
      {busy ? <Loader2 size={16} className="animate-spin" /> : <Icon size={16} />} {label}
    </button>
  )
}

function TxModal({ initial, onClose, onSave, busy, currency }) {
  const [type, setType] = useState(initial?.type || 'charge')
  const [amount, setAmount] = useState(initial ? String(initial.amount) : '')
  const [note, setNote] = useState(initial?.note || '')
  const [date, setDate] = useState((initial?.date || new Date().toISOString()).slice(0, 10))
  const [err, setErr] = useState('')

  function submit() {
    const n = Number(amount)
    if (!amount) return setErr('المبلغ مطلوب')
    if (Number.isNaN(n)) return setErr('المبلغ يجب أن يكون رقماً')
    if (n <= 0) return setErr('لا يمكن إدخال مبلغ سالب أو صفر')
    setErr('')
    onSave({ type, amount: n, note, date: new Date(date).toISOString() })
  }

  return (
    <div className="fixed inset-0 bg-black/50 z-40 flex items-end md:items-center justify-center" style={{ height: 'var(--visual-height, 100dvh)' }}>
      <div className="w-full md:max-w-sm bg-[rgb(14,34,31)] rounded-t-3xl md:rounded-3xl p-6 overflow-y-auto" style={{ maxHeight: 'calc(var(--visual-height, 100dvh) - 2rem)' }}>
        <div className="flex justify-between items-center mb-4">
          <h3 className="font-display font-800 text-white">{initial ? 'تعديل عملية' : 'عملية جديدة'}</h3>
          <button onClick={onClose}><X className="text-white/50" size={20} /></button>
        </div>
        <div className="grid grid-cols-2 gap-2 mb-3">
          {Object.entries(TX_TYPES).map(([k, v]) => (
            <button key={k} onClick={() => setType(k)}
              className={`py-2.5 rounded-xl text-xs ${type === k ? 'bg-primary text-[rgb(8,24,22)] font-bold' : 'bg-white/5 text-white/50'}`}>{v.label}</button>
          ))}
        </div>
        <div className="flex flex-col gap-3">
          <Field value={amount} onChange={(e) => setAmount(e.target.value)} placeholder={`المبلغ (${currency?.symbol || ''}) *`} type="number" />
          <Field value={date} onChange={(e) => setDate(e.target.value)} placeholder="التاريخ" type="date" />
          <Field value={note} onChange={(e) => setNote(e.target.value)} placeholder="ملاحظة / وصف" />
          {err && <p className="text-red-300 text-xs flex items-center gap-1"><AlertTriangle size={13} /> {err}</p>}
          <button onClick={submit} disabled={busy} className="bg-primary text-[rgb(8,24,22)] font-bold py-3 rounded-xl active:scale-95 transition-transform flex items-center justify-center gap-2 disabled:opacity-50">
            {busy && <Loader2 size={15} className="animate-spin" />} حفظ
          </button>
        </div>
      </div>
    </div>
  )
}

function EditCustomerModal({ customer, all, onClose, onSaved, onDelete }) {
  const [f, setF] = useState({
    name: customer.name || '', phone: customer.phone || '', address: customer.address || '',
    email: customer.email || '', category: customer.category || 'retail', notes: customer.notes || '',
    status: customer.status || 'active',
  })
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value })

  async function save() {
    const v = validateCustomer(f, all, customer.id)
    if (v) return setErr(v)
    setBusy(true); setErr('')
    try {
      await updateCustomer(customer.id, f, customer.name)
      onSaved('تم حفظ بيانات العميل')
    } catch (e) { setErr(e.message || 'تعذّر الحفظ') }
    finally { setBusy(false) }
  }

  return (
    <div className="fixed inset-0 bg-black/50 z-40 flex items-end md:items-center justify-center" style={{ height: 'var(--visual-height, 100dvh)' }}>
      <div className="w-full md:max-w-sm bg-[rgb(14,34,31)] rounded-t-3xl md:rounded-3xl p-6 overflow-y-auto" style={{ maxHeight: 'calc(var(--visual-height, 100dvh) - 2rem)' }}>
        <div className="flex justify-between items-center mb-4">
          <h3 className="font-display font-800 text-white">تعديل بيانات العميل</h3>
          <button onClick={onClose}><X className="text-white/50" size={20} /></button>
        </div>
        <div className="flex flex-col gap-3">
          <Field value={f.name} onChange={set('name')} placeholder="اسم العميل *" />
          <Field value={f.phone} onChange={set('phone')} placeholder="رقم واتساب" />
          <Field value={f.address} onChange={set('address')} placeholder="العنوان" />
          <Field value={f.email} onChange={set('email')} placeholder="البريد الإلكتروني" />
          <div className="flex gap-2">
            {CUSTOMER_CATEGORIES.map((c) => (
              <button key={c.id} onClick={() => setF({ ...f, category: c.id })}
                className={`flex-1 py-2 rounded-xl text-sm ${f.category === c.id ? 'bg-primary text-[rgb(8,24,22)] font-bold' : 'bg-white/5 text-white/50'}`}>{c.label}</button>
            ))}
          </div>
          <div className="flex gap-2">
            {[{ id: 'active', label: 'نشط' }, { id: 'inactive', label: 'متوقف' }].map((sx) => (
              <button key={sx.id} onClick={() => setF({ ...f, status: sx.id })}
                className={`flex-1 py-2 rounded-xl text-sm ${f.status === sx.id ? 'bg-[rgb(var(--color-secondary))] text-[rgb(8,24,22)] font-bold' : 'bg-white/5 text-white/50'}`}>{sx.label}</button>
            ))}
          </div>
          <Field value={f.notes} onChange={set('notes')} placeholder="ملاحظات" />
          {err && <p className="text-red-300 text-xs flex items-center gap-1"><AlertTriangle size={13} /> {err}</p>}
          <button onClick={save} disabled={busy} className="bg-primary text-[rgb(8,24,22)] font-bold py-3 rounded-xl active:scale-95 transition-transform flex items-center justify-center gap-2 disabled:opacity-50">
            {busy && <Loader2 size={15} className="animate-spin" />} حفظ
          </button>
          <button onClick={onDelete} className="text-red-300 text-sm font-bold py-2 flex items-center justify-center gap-1"><Trash2 size={14} /> حذف العميل</button>
        </div>
      </div>
    </div>
  )
}
