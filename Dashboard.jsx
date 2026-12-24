import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Wallet, Users, Sparkles, Store, ShoppingCart, ArrowUpRight } from 'lucide-react'
import { db } from '../lib/db'
import { useOffline, useOfflineShared } from '../lib/useOffline'
import Chart from '../components/Chart'
import { useMerchantAccess } from '../hooks/useMerchant'
import { useCurrency } from '../hooks/useShopProfile'

const LEAD_STATUSES = ['new', 'qualified', 'hot', 'cold']

export default function Dashboard() {
  const { merchantId } = useMerchantAccess()
  const { fmt } = useCurrency(merchantId)
  // القوائم تُستخدم كمصدر حي (تحديث فوري) وللرسم البياني فقط.
  const { data: customers } = useOffline('customers', { limit: 1000 })
  const { data: leads } = useOfflineShared('leads', { filters: { merchantId } })
  const { data: orders } = useOfflineShared('orders', { filters: { merchantId } })
  // أما الأرقام المعروضة فتُحسب في الخادم: القوائم تُقتطع عند حدّ قراءة،
  // فكانت العدادات تنقص بصمت مع كبر عدد العملاء والطلبات.
  const [totals, setTotals] = useState(null)

  useEffect(() => {
    if (!merchantId) return undefined
    let cancelled = false
    ;(async () => {
      const [owed, debtors, leadsTotal, hot, ordersCount, ...statusCounts] = await Promise.all([
        db.sum('customers', 'balance', { balance: { gt: 0 } }).catch(() => null),
        db.count('customers', { balance: { gt: 0 } }).catch(() => null),
        db.countShared('leads', { merchantId }).catch(() => null),
        db.countShared('leads', { merchantId, status: 'hot' }).catch(() => null),
        db.countShared('orders', { merchantId }).catch(() => null),
        ...LEAD_STATUSES.map((s) => db.countShared('leads', { merchantId, status: s }).catch(() => null)),
      ])
      if (cancelled) return
      setTotals({
        owed: owed ?? 0,
        debtors: debtors ?? 0,
        leads: leadsTotal ?? 0,
        hot: hot ?? 0,
        orders: ordersCount ?? 0,
        byStatus: statusCounts,
      })
    })()
    return () => { cancelled = true }
    // تتحدث الأرقام كلما تغيّرت البيانات الحية (إضافة عميل/طلب/عميل محتمل).
  }, [merchantId, customers?.length, leads?.length, orders?.length])

  const hotLeads = totals?.hot ?? (leads || []).filter((l) => l.status === 'hot').length
  const leadsTotal = totals?.leads ?? (leads || []).length
  const ordersTotal = totals?.orders ?? (orders || []).length
  const dueCount = totals?.debtors ?? (customers || []).filter((c) => (c.balance || 0) > 0).length
  const totalOwed = totals?.owed ?? null

  const byStatus = LEAD_STATUSES.map((s, i) => ({
    key: s,
    count: totals?.byStatus?.[i] ?? (leads || []).filter((l) => l.status === s).length,
  }))

  return (
    <div className="px-5 max-w-6xl mx-auto w-full">
      <header className="pt-4 pb-6 flex items-center justify-between">
        <div>
          <p className="text-white/40 text-xs mb-1">أهلاً بك في</p>
          <h1 className="font-display font-900 text-2xl text-[rgb(var(--color-secondary))] flex items-center gap-2">
            تاجرلي <Store size={20} className="text-primary" />
          </h1>
        </div>
      </header>

      <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-6">
        <StatCard icon={Wallet} label="مبالغ مستحقة" value={totalOwed == null ? '…' : fmt(totalOwed)} sub={`${dueCount} عميل`} to="/debts" />
        <StatCard icon={Users} label="عملاء محتملون" value={leadsTotal} sub={`${hotLeads} جاهزون للبيع`} to="/leads" />
        <StatCard icon={ShoppingCart} label="الطلبات" value={ordersTotal} sub="عبر الواتساب" to="/catalog" />
        <StatCard icon={Sparkles} label="الحملات" value="إدارة" sub="مسابقات تفاعلية" to="/campaigns" />
      </div>

      <div className="card-surface rounded-3xl p-5 mb-6 rise-in">
        <h3 className="font-display font-800 text-white mb-3">تصنيف العملاء المحتملين</h3>
        {leadsTotal > 0 ? (
          <Chart
            spec={{
              kind: 'donut',
              labels: byStatus.map((s) => labelFor(s.key)),
              series: [{ name: 'عملاء', data: byStatus.map((s) => s.count) }],
              options: { title: '' },
            }}
          />
        ) : (
          <p className="text-white/40 text-sm py-6 text-center">لا يوجد عملاء محتملون بعد. شارك رابط نموذج التأهيل من صفحة العملاء.</p>
        )}
      </div>

      <div className="card-surface rounded-3xl p-5 mb-6">
        <h3 className="font-display font-800 text-white mb-1">كيف يعمل تاجرلي</h3>
        <p className="text-white/50 text-sm leading-relaxed">
          سجّل الديون وأرسل كشوف حساب وإيصالات من رقم واتساب متجرك، اعرض كتالوج منتجاتك للعملاء عبر رابط عام،
          افرز العملاء المهتمين بأسئلة ذكية، وأدر مسابقات تفاعلية لجمع بيانات عملاء جدد — كل ذلك من لوحة واحدة.
        </p>
      </div>
    </div>
  )
}

function labelFor(s) {
  return { new: 'جديد', qualified: 'مؤهل', hot: 'جاهز للبيع', cold: 'بارد' }[s] || s
}

function StatCard({ icon: Icon, label, value, sub, to }) {
  return (
    <Link to={to} className="card-surface rounded-2xl p-4 flex flex-col gap-2 hover:bg-white/5 transition-colors">
      <div className="flex items-center justify-between">
        <div className="w-9 h-9 rounded-xl bg-primary/15 flex items-center justify-center">
          <Icon size={17} className="text-primary" />
        </div>
        <ArrowUpRight size={14} className="text-white/30" />
      </div>
      <div>
        <p className="font-display font-900 text-lg text-white leading-none">{value}</p>
        <p className="text-white/40 text-[11px] mt-1">{label}</p>
        <p className="text-primary/70 text-[10px] mt-0.5">{sub}</p>
      </div>
    </Link>
  )
}
