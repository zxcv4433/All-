import { useState } from 'react'
import { useParams } from 'react-router-dom'
import { CheckCircle2, Users } from 'lucide-react'
import { db } from '../lib/db'

const BUDGETS = ['أقل من 500', '500 - 2000', '2000 - 5000', 'أكثر من 5000']
const TIMELINES = ['اليوم', 'خلال أسبوع', 'خلال شهر', 'أستكشف فقط']

export default function PublicLead() {
  const { merchantId } = useParams()
  const [form, setForm] = useState({ name: '', phone: '', budget: '', timeline: '', interest: '' })
  const [sent, setSent] = useState(false)
  const [saving, setSaving] = useState(false)

  async function submit() {
    if (!form.name || !form.phone) return
    setSaving(true)
    const status =
      (form.budget === BUDGETS[2] || form.budget === BUDGETS[3]) && (form.timeline === TIMELINES[0] || form.timeline === TIMELINES[1])
        ? 'hot'
        : 'new'
    await db.insertShared('leads', { ...form, status, merchantId }, undefined, { groupId: 'key:shop', visibleTo: merchantId ? `user:${merchantId}` : 'creator-and-admin' })
    setSaving(false)
    setSent(true)
  }

  if (sent) {
    return (
      <div className="h-full flex flex-col items-center justify-center gap-4 px-8 text-center pt-[env(safe-area-inset-top,0px)]">
        <CheckCircle2 size={48} className="text-primary" />
        <h2 className="font-display font-800 text-xl text-white">شكراً لك!</h2>
        <p className="text-white/50 text-sm">استلمنا بياناتك وسيتواصل معك فريقنا قريباً.</p>
      </div>
    )
  }

  return (
    <div className="px-6 pt-10 pb-10 max-w-md mx-auto pt-[calc(env(safe-area-inset-top,0px)+2.5rem)]">
      <div className="w-14 h-14 rounded-2xl bg-primary/15 flex items-center justify-center mx-auto mb-4">
        <Users className="text-primary" size={26} />
      </div>
      <h1 className="font-display font-900 text-xl text-white text-center mb-1">أخبرنا عن اهتمامك</h1>
      <p className="text-white/40 text-sm text-center mb-6">إجابات سريعة تساعدنا في خدمتك بشكل أفضل</p>

      <div className="flex flex-col gap-3">
        <input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="الاسم" className="bg-white/5 rounded-xl px-4 py-3 text-white text-sm outline-none placeholder:text-white/30" />
        <input value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} placeholder="رقم واتساب" className="bg-white/5 rounded-xl px-4 py-3 text-white text-sm outline-none placeholder:text-white/30" />

        <p className="text-white/40 text-xs mt-1">ميزانيتك التقريبية</p>
        <div className="grid grid-cols-2 gap-2">
          {BUDGETS.map((b) => (
            <Chip key={b} active={form.budget === b} label={b} onClick={() => setForm({ ...form, budget: b })} />
          ))}
        </div>

        <p className="text-white/40 text-xs mt-1">متى تنوي الشراء؟</p>
        <div className="grid grid-cols-2 gap-2">
          {TIMELINES.map((t) => (
            <Chip key={t} active={form.timeline === t} label={t} onClick={() => setForm({ ...form, timeline: t })} />
          ))}
        </div>

        <textarea value={form.interest} onChange={(e) => setForm({ ...form, interest: e.target.value })} placeholder="ما الذي يهمك تحديداً؟" rows={2} className="bg-white/5 rounded-xl px-4 py-3 text-white text-sm outline-none placeholder:text-white/30 resize-none mt-1" />

        <button onClick={submit} disabled={saving} className="bg-primary text-[rgb(8,24,22)] font-bold py-3 rounded-xl mt-2 active:scale-95 transition-transform disabled:opacity-50">
          إرسال
        </button>
      </div>
    </div>
  )
}

function Chip({ active, label, onClick }) {
  return (
    <button
      onClick={onClick}
      className={`text-xs font-bold py-2.5 rounded-xl transition-colors ${active ? 'bg-primary text-[rgb(8,24,22)]' : 'bg-white/5 text-white/60'}`}
    >
      {label}
    </button>
  )
}
