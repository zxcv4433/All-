import { useState } from 'react'
import { Sparkles, Plus, X, Share2, Users2, Power } from 'lucide-react'
import { db } from '../lib/db'
import { useLiveShared } from '../lib/useLive'
import { share } from '../lib/share'
import { useMerchantAccess } from '../hooks/useMerchant'

export default function Campaigns() {
  const { merchantId } = useMerchantAccess()
  const { data: campaigns, loading } = useLiveShared('campaigns', { filters: { merchantId }, order: '-createdAt' })
  const { data: entries } = useLiveShared('campaign_entries', { filters: { merchantId }, order: '-createdAt' })
  const [showAdd, setShowAdd] = useState(false)
  const [openId, setOpenId] = useState(null)

  async function toggleActive(c) {
    await db.updateShared('campaigns', c.id, { active: !c.active })
  }

  function shareCampaign(c) {
    const base = (import.meta.env.VITE_APP_URL || window.location.origin).replace(/\/$/, '')
    share.link({ title: c.title, text: 'شارك بياناتك واربح!', url: `${base}/#/play/${c.id}` })
  }

  return (
    <div className="px-5 max-w-4xl mx-auto w-full">
      <header className="pt-4 pb-4 flex items-center justify-between">
        <div>
          <h1 className="font-display font-900 text-2xl text-white flex items-center gap-2">
            <Sparkles className="text-primary" size={22} /> الحملات التفاعلية
          </h1>
          <p className="text-white/40 text-sm mt-1">أنشئ مسابقات لجمع بيانات عملاء جدد.</p>
        </div>
        <button onClick={() => setShowAdd(true)} className="flex items-center gap-1 text-primary text-sm font-bold shrink-0">
          <Plus size={16} /> حملة جديدة
        </button>
      </header>

      {loading ? (
        <p className="text-white/30 text-sm text-center py-10">جارِ التحميل…</p>
      ) : campaigns?.length === 0 ? (
        <p className="text-white/30 text-sm text-center py-10">لا يوجد حملات بعد.</p>
      ) : (
        <div className="grid md:grid-cols-2 gap-3">
          {campaigns.map((c) => {
            const own = (entries || []).filter((e) => e.campaignId === c.id)
            return (
              <div key={c.id} className="card-surface rounded-2xl p-4">
                <div className="flex justify-between items-start mb-2">
                  <div>
                    <p className="text-white font-bold">{c.title}</p>
                    <p className="text-white/40 text-xs mt-0.5">{c.description}</p>
                  </div>
                  <button onClick={() => toggleActive(c)} className={`shrink-0 flex items-center gap-1 text-[10px] font-bold px-2 py-1 rounded-full ${c.active ? 'bg-primary/20 text-primary' : 'bg-white/5 text-white/30'}`}>
                    <Power size={11} /> {c.active ? 'نشطة' : 'متوقفة'}
                  </button>
                </div>
                <div className="flex gap-2 mt-3">
                  <button onClick={() => shareCampaign(c)} className="flex items-center gap-1.5 flex-1 justify-center bg-white/5 text-white text-xs font-bold py-2 rounded-lg">
                    <Share2 size={13} /> مشاركة
                  </button>
                  <button onClick={() => setOpenId(openId === c.id ? null : c.id)} className="flex items-center gap-1.5 flex-1 justify-center bg-primary/15 text-primary text-xs font-bold py-2 rounded-lg">
                    <Users2 size={13} /> المشاركون ({own.length})
                  </button>
                </div>
                {openId === c.id && (
                  <div className="mt-3 flex flex-col gap-2 max-h-40 overflow-y-auto">
                    {own.length === 0 && <p className="text-white/30 text-xs text-center py-3">لا يوجد مشاركون بعد.</p>}
                    {own.map((e) => (
                      <div key={e.id} className="flex justify-between items-center bg-white/5 rounded-lg px-3 py-2 text-xs">
                        <span className="text-white">{e.name}</span>
                        <span className="text-white/30">{e.phone}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )
          })}
        </div>
      )}

      {showAdd && <AddCampaignModal merchantId={merchantId} onClose={() => setShowAdd(false)} />}
    </div>
  )
}

function AddCampaignModal({ merchantId, onClose }) {
  const [title, setTitle] = useState('')
  const [description, setDescription] = useState('')
  const [prizes, setPrizes] = useState('')
  const [saving, setSaving] = useState(false)

  async function save() {
    if (!title || !prizes) return
    setSaving(true)
    await db.insertShared('campaigns', {
      title,
      description,
      prizes: prizes.split(',').map((p) => p.trim()).filter(Boolean),
      active: true,
      merchantId,
    }, undefined, { visibleTo: 'public' })
    setSaving(false)
    onClose()
  }

  return (
    <div className="fixed inset-0 bg-black/50 z-40 flex items-end md:items-center justify-center" style={{ height: 'var(--visual-height, 100dvh)' }}>
      <div className="w-full md:max-w-sm bg-[rgb(14,34,31)] rounded-t-3xl md:rounded-3xl p-6 overflow-y-auto" style={{ maxHeight: 'calc(var(--visual-height, 100dvh) - 2rem)' }}>
        <div className="flex justify-between items-center mb-4">
          <h3 className="font-display font-800 text-white">حملة جديدة</h3>
          <button onClick={onClose}><X className="text-white/50" size={20} /></button>
        </div>
        <div className="flex flex-col gap-3">
          <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="عنوان الحملة (مثال: عجلة الحظ)" className="bg-white/5 rounded-xl px-4 py-3 text-white text-sm outline-none placeholder:text-white/30" />
          <textarea value={description} onChange={(e) => setDescription(e.target.value)} placeholder="وصف قصير" rows={2} className="bg-white/5 rounded-xl px-4 py-3 text-white text-sm outline-none placeholder:text-white/30 resize-none" />
          <input value={prizes} onChange={(e) => setPrizes(e.target.value)} placeholder="الجوائز، افصل بينها بفاصلة (خصم 10%, هدية مجانية)" className="bg-white/5 rounded-xl px-4 py-3 text-white text-sm outline-none placeholder:text-white/30" />
          <button onClick={save} disabled={saving} className="bg-primary text-[rgb(8,24,22)] font-bold py-3 rounded-xl mt-1 active:scale-95 transition-transform disabled:opacity-50">
            حفظ
          </button>
        </div>
      </div>
    </div>
  )
}
