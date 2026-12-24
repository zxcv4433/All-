import { useEffect, useState } from 'react'
import { useParams } from 'react-router-dom'
import { Wallet, CheckCircle2, Loader2, CreditCard } from 'lucide-react'
import { db } from '../lib/db'
import { payments } from '../lib/payments'
import { getCurrency, formatAmount, DEFAULT_CURRENCY } from '../currency'

export default function PublicPay() {
  const { id } = useParams()
  const [link, setLink] = useState(null)
  const [notFound, setNotFound] = useState(false)
  const [busy, setBusy] = useState(false)
  const [paid, setPaid] = useState(false)

  useEffect(() => {
    db.getShared('paymentLinks', id).then((l) => {
      if (!l) return setNotFound(true)
      setLink(l)
      setPaid(!!l.paid)
    }).catch(() => setNotFound(true))
  }, [id])

  // Reconcile a successful redirect back from checkout.
  useEffect(() => {
    const q = new URLSearchParams(window.location.search)
    const status = q.get('payment')
    const orderId = q.get('order')
    if (status === 'success' && orderId === id) {
      db.updateShared('paymentLinks', id, { paid: true }).then(() => setPaid(true)).catch(() => {})
    }
  }, [id])

  async function pay() {
    if (!link) return
    setBusy(true)
    try {
      const base = `${window.location.origin}${window.location.pathname}`
      await payments.checkout({
        sku: `debt-${id}`,
        name: `تسديد دين - ${link.customerName || ''}`,
        amount: Number(link.amount || 0),
        currency: link.currency || DEFAULT_CURRENCY,
        successPath: `${base}?payment=success&order=${id}#/pay/${id}`,
        cancelPath: `${base}?payment=canceled&order=${id}#/pay/${id}`,
        metadata: { linkId: id },
      })
    } catch (e) {
      setBusy(false)
      alert(payErrorText(e))
    }
  }

  return (
    <div className="min-h-full flex items-center justify-center px-5 pt-[env(safe-area-inset-top,0px)]">
      <div className="w-full max-w-sm card-surface rounded-3xl p-6 text-center">
        <div className="w-14 h-14 rounded-2xl bg-primary/15 flex items-center justify-center mx-auto mb-4">
          <Wallet className="text-primary" size={26} />
        </div>

        {notFound ? (
          <p className="text-white/40 text-sm py-6">رابط الدفع غير موجود أو منتهي الصلاحية.</p>
        ) : !link ? (
          <p className="text-white/30 text-sm py-6">جارِ التحميل…</p>
        ) : paid ? (
          <>
            <CheckCircle2 className="text-primary mx-auto mb-3" size={36} />
            <h1 className="font-display font-800 text-white text-lg mb-1">تم استلام الدفعة</h1>
            <p className="text-white/40 text-sm">شكراً لك {link.customerName}، تم تسجيل دفعتك بنجاح وسيتم تحديث رصيدك قريباً.</p>
          </>
        ) : (
          <>
            <h1 className="font-display font-800 text-white text-lg mb-1">{link.customerName}</h1>
            <p className="text-white/40 text-xs mb-4">المبلغ المطلوب سداده</p>
            <p className="font-display font-900 text-3xl text-[rgb(var(--color-secondary))] mb-6">
              {formatAmount(link.amount, link.currency)} <span className="text-sm text-white/40 font-normal">{getCurrency(link.currency).symbol}</span>
            </p>
            <button
              onClick={pay}
              disabled={busy}
              className="w-full flex items-center justify-center gap-2 bg-primary text-[rgb(8,24,22)] font-bold py-3.5 rounded-2xl active:scale-95 transition-transform disabled:opacity-50"
            >
              {busy ? <Loader2 className="animate-spin" size={18} /> : <CreditCard size={18} />}
              {busy ? 'جارِ التحويل…' : 'ادفع الآن إلكترونياً'}
            </button>
            <p className="text-white/25 text-[11px] mt-3">دفع آمن مباشرة إلى حساب المتجر.</p>
          </>
        )}
      </div>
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
