import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { LayoutGrid, Wallet, Store, Users, Sparkles, ArrowRight, Lock } from 'lucide-react'

// Static demo data only — no real store data is ever loaded here.
// Any signed-in account that is NOT the store owner lands on this page to see
// what the merchant dashboard looks like, without touching real customers/debts.

const demoStats = [
  { label: 'إجمالي الديون', value: '12,450 ر.س', color: 'text-secondary' },
  { label: 'عملاء نشطون', value: '38', color: 'text-primary' },
  { label: 'طلبات هذا الشهر', value: '96', color: 'text-primary' },
]

const demoDebts = [
  { name: 'محمد العتيبي', phone: '05xxxxxxxx', amount: '850 ر.س', status: 'متأخر' },
  { name: 'سارة القحطاني', phone: '05xxxxxxxx', amount: '320 ر.س', status: 'قريب' },
  { name: 'خالد الدوسري', phone: '05xxxxxxxx', amount: '1,200 ر.س', status: 'مسدد جزئياً' },
]

const demoProducts = [
  { name: 'قهوة عربية فاخرة', price: '45 ر.س' },
  { name: 'عسل سدر طبيعي', price: '120 ر.س' },
  { name: 'تمر خلاص', price: '60 ر.س' },
]

const demoLeads = [
  { name: 'عبدالله المطيري', phone: '05xxxxxxxx', tag: 'مهتم' },
  { name: 'نورة الشهري', phone: '05xxxxxxxx', tag: 'جديد' },
]

const tabs = [
  { key: 'overview', label: 'الرئيسية', icon: LayoutGrid },
  { key: 'debts', label: 'الديون', icon: Wallet },
  { key: 'catalog', label: 'المتجر', icon: Store },
  { key: 'leads', label: 'العملاء', icon: Users },
  { key: 'campaigns', label: 'الحملات', icon: Sparkles },
]

function Locked({ children }) {
  return (
    <div className="relative">
      <div className="pointer-events-none opacity-90">{children}</div>
    </div>
  )
}

export default function MerchantPreview() {
  const [tab, setTab] = useState('overview')
  const navigate = useNavigate()

  return (
    <div className="h-full overflow-y-auto pb-24 pt-[env(safe-area-inset-top,0px)]">
      <div className="sticky top-0 z-20 bg-secondary/15 border-b border-secondary/30 backdrop-blur px-4 py-2.5 flex items-center gap-2">
        <Lock size={15} className="text-secondary shrink-0" />
        <p className="text-[12px] text-secondary/90 leading-snug flex-1">
          وضع المعاينة — بيانات تجريبية فقط، لا تعديل ولا اطلاع على بيانات المتجر الحقيقية.
        </p>
        <button
          onClick={() => navigate('/')}
          className="flex items-center gap-1 text-[11px] text-white/60 shrink-0"
        >
          رجوع <ArrowRight size={13} />
        </button>
      </div>

      <div className="px-4 pt-4">
        <h1 className="font-display font-900 text-xl text-white mb-1">معاينة لوحة تحكم التاجر</h1>
        <p className="text-white/40 text-xs mb-4">هذا استعراض توضيحي لشكل لوحة التحكم — دون أي صلاحية تعديل.</p>

        <div className="flex gap-2 overflow-x-auto mb-5">
          {tabs.map(({ key, label, icon: Icon }) => (
            <button
              key={key}
              onClick={() => setTab(key)}
              className={`flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs whitespace-nowrap transition-colors ${
                tab === key ? 'bg-primary/20 text-primary font-bold' : 'card-surface text-white/50'
              }`}
            >
              <Icon size={14} /> {label}
            </button>
          ))}
        </div>

        <Locked>
          {tab === 'overview' && (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {demoStats.map((s) => (
                <div key={s.label} className="card-surface rounded-2xl p-4">
                  <p className="text-white/40 text-[11px] mb-1">{s.label}</p>
                  <p className={`font-display font-800 text-lg ${s.color}`}>{s.value}</p>
                </div>
              ))}
            </div>
          )}

          {tab === 'debts' && (
            <div className="flex flex-col gap-2">
              {demoDebts.map((d) => (
                <div key={d.name} className="card-surface rounded-2xl p-4 flex items-center justify-between">
                  <div>
                    <p className="text-white font-bold text-sm">{d.name}</p>
                    <p className="text-white/40 text-xs">{d.phone} · {d.status}</p>
                  </div>
                  <p className="text-secondary font-bold text-sm">{d.amount}</p>
                </div>
              ))}
            </div>
          )}

          {tab === 'catalog' && (
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              {demoProducts.map((p) => (
                <div key={p.name} className="card-surface rounded-2xl p-3">
                  <div className="w-full aspect-square rounded-xl bg-white/5 mb-2 flex items-center justify-center">
                    <Store size={22} className="text-white/20" />
                  </div>
                  <p className="text-white text-xs font-bold leading-tight mb-0.5">{p.name}</p>
                  <p className="text-primary text-xs font-bold">{p.price}</p>
                </div>
              ))}
            </div>
          )}

          {tab === 'leads' && (
            <div className="flex flex-col gap-2">
              {demoLeads.map((l) => (
                <div key={l.name} className="card-surface rounded-2xl p-4 flex items-center justify-between">
                  <div>
                    <p className="text-white font-bold text-sm">{l.name}</p>
                    <p className="text-white/40 text-xs">{l.phone}</p>
                  </div>
                  <span className="text-[11px] bg-primary/15 text-primary px-2.5 py-1 rounded-full">{l.tag}</span>
                </div>
              ))}
            </div>
          )}

          {tab === 'campaigns' && (
            <div className="card-surface rounded-2xl p-5 text-center">
              <Sparkles size={26} className="text-secondary mx-auto mb-2" />
              <p className="text-white font-bold text-sm mb-1">حملة "عرض نهاية الأسبوع"</p>
              <p className="text-white/40 text-xs">مثال توضيحي لحملة تفاعلية عبر واتساب</p>
            </div>
          )}
        </Locked>
      </div>
    </div>
  )
}
