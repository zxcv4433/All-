import { useState } from 'react'
import { Users, MessageCircle, Share2 } from 'lucide-react'
import { db } from '../lib/db'
import { useOfflineShared } from '../lib/useOffline'
import { share } from '../lib/share'
import { useMerchantAccess } from '../hooks/useMerchant'
import { useInboundLeads } from '../hooks/inboundBridge'
import InboundHint from '../components/InboundHint'

const STATUS = [
  { key: 'new', label: 'جديد', color: 'bg-white/10 text-white/60' },
  { key: 'qualified', label: 'مؤهل', color: 'bg-blue-500/20 text-blue-300' },
  { key: 'hot', label: 'جاهز للبيع', color: 'bg-primary/20 text-primary' },
  { key: 'cold', label: 'بارد', color: 'bg-white/5 text-white/30' },
]

export default function Leads() {
  const { merchantId, isOwner } = useMerchantAccess()
  const { data: leads, loading } = useOfflineShared('leads', { filters: { merchantId }, order: '-createdAt' })
  const { received } = useInboundLeads({ merchantId, isOwner, existing: leads })
  const [filter, setFilter] = useState('all')

  const shown = (leads || []).filter((l) => filter === 'all' || l.status === filter)

  function shareForm() {
    const base = (import.meta.env.VITE_APP_URL || window.location.origin).replace(/\/$/, '')
    share.link({ title: 'نموذج تأهيل العملاء', text: 'أخبرنا باهتمامك ونتواصل معك', url: `${base}/#/apply/${merchantId}` })
  }

  async function setStatus(id, status) {
    await db.updateShared('leads', id, { status })
  }

  return (
    <div className="px-5 max-w-4xl mx-auto w-full">
      <header className="pt-4 pb-4 flex items-center justify-between">
        <div>
          <h1 className="font-display font-900 text-2xl text-white flex items-center gap-2">
            <Users className="text-primary" size={22} /> العملاء المحتملون
          </h1>
          <p className="text-white/40 text-sm mt-1">راجع إجابات نموذج التأهيل وصنّف العملاء الجادين.</p>
        </div>
        <button onClick={shareForm} className="flex items-center gap-1.5 bg-white/5 text-white text-xs font-bold px-3 py-2 rounded-xl shrink-0">
          <Share2 size={14} /> مشاركة النموذج
        </button>
      </header>

      <InboundHint
        merchantId={merchantId}
        count={received}
        title="استقبال نموذج «اتصل بنا» من موقعك"
        note="وجّه نموذج التواصل في موقعك إلى الرابط الوارد الذي زوّدك به مالك التطبيق، وكل رسالة تصل تظهر هنا مباشرة كعميل محتمل."
        fields={['name', 'phone', 'email', 'budget', 'timeline', 'message', 'merchantId']}
      />

      <div className="flex gap-2 mb-4 overflow-x-auto">
        <FilterChip active={filter === 'all'} onClick={() => setFilter('all')} label={`الكل (${leads?.length || 0})`} />
        {STATUS.map((s) => (
          <FilterChip key={s.key} active={filter === s.key} onClick={() => setFilter(s.key)} label={s.label} />
        ))}
      </div>

      {loading ? (
        <p className="text-white/30 text-sm text-center py-10">جارِ التحميل…</p>
      ) : shown.length === 0 ? (
        <p className="text-white/30 text-sm text-center py-10">لا يوجد عملاء محتملون هنا بعد.</p>
      ) : (
        <div className="grid md:grid-cols-2 gap-3">
          {shown.map((l) => {
            const st = STATUS.find((s) => s.key === l.status) || STATUS[0]
            return (
              <div key={l.id} className="card-surface rounded-2xl p-4">
                <div className="flex justify-between items-start mb-2">
                  <div>
                    <p className="text-white font-bold">{l.name}</p>
                    <p className="text-white/30 text-xs">{l.phone}</p>
                    {l.source === 'website' && <span className="text-[10px] text-[rgb(var(--color-secondary))] font-bold">من نموذج الموقع</span>}
                  </div>
                  <span className={`text-[10px] font-bold px-2 py-1 rounded-full ${st.color}`}>{st.label}</span>
                </div>
                <p className="text-white/50 text-xs mb-1">الميزانية: {l.budget || '—'}</p>
                <p className="text-white/50 text-xs mb-1">وقت الشراء: {l.timeline || '—'}</p>
                {l.interest && <p className="text-white/50 text-xs mb-3">الاهتمام: {l.interest}</p>}
                <div className="flex gap-2 mt-3">
                  <select
                    value={l.status}
                    onChange={(e) => setStatus(l.id, e.target.value)}
                    className="flex-1 bg-white/5 text-white text-xs rounded-lg px-2 py-2 outline-none"
                  >
                    {STATUS.map((s) => <option key={s.key} value={s.key} className="bg-[rgb(14,34,31)]">{s.label}</option>)}
                  </select>
                  {l.phone && (
                    <button
                      onClick={() => share.whatsapp(l.phone, `مرحباً ${l.name}، شكراً لاهتمامك بمنتجاتنا! كيف يمكنني مساعدتك؟`)}
                      className="flex items-center gap-1 bg-primary/15 text-primary text-xs font-bold px-3 py-2 rounded-lg"
                    >
                      <MessageCircle size={13} /> تواصل
                    </button>
                  )}
                </div>
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}

function FilterChip({ active, onClick, label }) {
  return (
    <button
      onClick={onClick}
      className={`shrink-0 px-3 py-1.5 rounded-full text-xs font-bold transition-colors ${active ? 'bg-primary text-[rgb(8,24,22)]' : 'bg-white/5 text-white/50'}`}
    >
      {label}
    </button>
  )
}
