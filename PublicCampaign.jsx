import { useEffect, useState } from 'react'
import { useParams } from 'react-router-dom'
import { Sparkles, Gift, PartyPopper } from 'lucide-react'
import { db } from '../lib/db'

export default function PublicCampaign() {
  const { id } = useParams()
  const [campaign, setCampaign] = useState(undefined)
  const [form, setForm] = useState({ name: '', phone: '', answer: '' })
  const [spinning, setSpinning] = useState(false)
  const [prize, setPrize] = useState(null)

  useEffect(() => {
    db.getShared('campaigns', id).then(setCampaign).catch(() => setCampaign(null))
  }, [id])

  async function play() {
    if (!form.name || !form.phone) return
    setSpinning(true)
    const chosen = campaign.prizes[Math.floor(Math.random() * campaign.prizes.length)]
    setTimeout(async () => {
      await db.insertShared('campaign_entries', { campaignId: campaign.id, campaignTitle: campaign.title, merchantId: campaign.merchantId, ...form, prize: chosen }, undefined, {
        groupId: 'key:shop',
        visibleTo: campaign.merchantId ? `user:${campaign.merchantId}` : 'creator-and-admin',
      })
      setPrize(chosen)
      setSpinning(false)
    }, 1400)
  }

  if (campaign === undefined) {
    return <div className="h-full flex items-center justify-center text-white/30 text-sm">جارِ التحميل…</div>
  }
  if (!campaign || campaign.active === false) {
    return (
      <div className="h-full flex flex-col items-center justify-center gap-3 px-8 text-center">
        <Sparkles className="text-white/20" size={40} />
        <p className="text-white/40 text-sm">هذه الحملة غير متاحة حالياً.</p>
      </div>
    )
  }

  if (prize) {
    return (
      <div className="h-full flex flex-col items-center justify-center gap-4 px-8 text-center pt-[env(safe-area-inset-top,0px)]">
        <PartyPopper size={52} className="text-[rgb(var(--color-secondary))] coin-float" />
        <h2 className="font-display font-900 text-2xl text-white">مبروك!</h2>
        <p className="text-primary font-display font-800 text-xl">{prize}</p>
        <p className="text-white/40 text-sm">سيتواصل معك فريقنا عبر واتساب لتفعيل جائزتك.</p>
      </div>
    )
  }

  return (
    <div className="px-6 pt-10 pb-10 max-w-md mx-auto pt-[calc(env(safe-area-inset-top,0px)+2.5rem)] text-center">
      <div className="w-16 h-16 rounded-2xl bg-primary/15 flex items-center justify-center mx-auto mb-4 coin-float">
        <Gift className="text-primary" size={30} />
      </div>
      <h1 className="font-display font-900 text-xl text-white mb-1">{campaign.title}</h1>
      <p className="text-white/40 text-sm mb-6">{campaign.description}</p>

      {spinning ? (
        <div className="py-10">
          <div className="w-12 h-12 border-4 border-primary/30 border-t-primary rounded-full animate-spin mx-auto" />
          <p className="text-white/40 text-sm mt-4">جارِ سحب الجائزة…</p>
        </div>
      ) : (
        <div className="flex flex-col gap-3 text-right">
          <input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="الاسم" className="bg-white/5 rounded-xl px-4 py-3 text-white text-sm outline-none placeholder:text-white/30" />
          <input value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} placeholder="رقم واتساب" className="bg-white/5 rounded-xl px-4 py-3 text-white text-sm outline-none placeholder:text-white/30" />
          <input value={form.answer} onChange={(e) => setForm({ ...form, answer: e.target.value })} placeholder="ما الذي يهمك أكثر؟ (اختياري)" className="bg-white/5 rounded-xl px-4 py-3 text-white text-sm outline-none placeholder:text-white/30" />
          <button onClick={play} className="bg-primary text-[rgb(8,24,22)] font-bold py-3 rounded-xl mt-2 active:scale-95 transition-transform">
            شارك واربح الآن
          </button>
        </div>
      )}
    </div>
  )
}
