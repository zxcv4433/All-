import { useEffect, useState } from 'react'
import {
  Settings as SettingsIcon, MessageCircle, CheckCircle2, XCircle, LogOut,
  Store, Layers, Users, Wallet, SlidersHorizontal, Plus, X, Trash2, Pencil, Search, CreditCard, Loader2, KeyRound, ShieldCheck,
  Archive, Download, Upload, AlertTriangle, RotateCcw, Bot,
} from 'lucide-react'
import { db } from '../lib/db'
import { auth } from '../lib/auth'
import { whatsapp } from '../lib/whatsapp'
import { saveWaAccount } from '../hooks/useWhatsappAI'
import { payments } from '../lib/payments'
import { useLive, useLiveShared } from '../lib/useLive'
import { useMerchantAccess } from '../hooks/useMerchant'
import { STORE_TYPES, getStoreType } from '../storeTypes'
import { CURRENCIES, DEFAULT_CURRENCY, getCurrency } from '../currency'
import { useNetwork } from '../hooks/useNetwork'
import {
  exportBackupToDevice, readBackupFile, restoreBackup, backupTotal, BACKUP_SPEC,
} from '../hooks/backupService'
import { useMerchantAccounts } from '../hooks/merchantDirectory'
import { formatDateTime, addDays } from '../dates'
import { HIDDEN_PLAN_IDS, SUBSCRIPTION_CURRENCY } from '../hooks/subscriptionService'
import { getAssistantConfig, saveAssistantConfig, DEFAULT_ASSISTANT, defaultGreeting } from '../hooks/storeAssistant'
import LicenseTab from '../components/LicenseTab'
import AdminLicensesTab from '../components/AdminLicensesTab'

export default function Settings() {
  const { isOwner, merchantId } = useMerchantAccess()

  const TABS = [
    { key: 'store', label: 'المتجر', icon: Store },
    ...(isOwner ? [{ key: 'plans', label: 'الخطط والاشتراكات', icon: Layers }] : []),
    ...(isOwner ? [{ key: 'licenses', label: 'الاشتراكات والتراخيص', icon: ShieldCheck }] : [{ key: 'license', label: 'اشتراكي', icon: KeyRound }]),
    { key: 'users', label: 'المستخدمون', icon: Users },
    ...(isOwner ? [{ key: 'payments', label: 'المدفوعات', icon: Wallet }] : []),
    { key: 'assistant', label: 'مساعد المتجر الذكي', icon: Bot },
    { key: 'defaults', label: 'إعدادات افتراضية', icon: SlidersHorizontal },
    { key: 'backup', label: 'النسخ الاحتياطي', icon: Archive },
  ]
  const [tab, setTab] = useState('store')

  return (
    <div className="px-5 max-w-5xl mx-auto w-full pb-8">
      <header className="pt-4 pb-4">
        <h1 className="font-display font-900 text-2xl text-white flex items-center gap-2">
          <SettingsIcon className="text-primary" size={22} /> {isOwner ? 'لوحة تحكم المالك' : 'إعدادات متجري'}
        </h1>
        <p className="text-white/40 text-sm mt-1">أدر متجرك، خططك، عملاءك ومدفوعاتك من مكان واحد.</p>
      </header>

      <div className="flex gap-2 mb-5 overflow-x-auto pb-1">
        {TABS.map((t) => {
          const Icon = t.icon
          return (
            <button
              key={t.key}
              onClick={() => setTab(t.key)}
              className={`shrink-0 flex items-center gap-1.5 px-3.5 py-2 rounded-full text-xs font-bold transition-colors ${tab === t.key ? 'bg-primary text-[rgb(8,24,22)]' : 'bg-white/5 text-white/50'}`}
            >
              <Icon size={13} /> {t.label}
            </button>
          )
        })}
      </div>

      {tab === 'store' && <StoreTab merchantId={merchantId} />}
      {tab === 'plans' && isOwner && <PlansTab />}
      {tab === 'licenses' && isOwner && <AdminLicensesTab />}
      {tab === 'license' && !isOwner && <LicenseTab merchantId={merchantId} />}
      {tab === 'users' && <UsersTab merchantId={merchantId} isOwner={isOwner} />}
      {tab === 'payments' && isOwner && <PaymentsTab />}
      {tab === 'assistant' && <AssistantTab merchantId={merchantId} />}
      {tab === 'defaults' && <DefaultsTab merchantId={merchantId} />}
      {tab === 'backup' && <BackupTab merchantId={merchantId} />}

      <button onClick={() => auth.signOut()} className="flex items-center gap-2 text-white/40 text-sm font-bold mt-8">
        <LogOut size={15} /> تسجيل الخروج
      </button>
    </div>
  )
}

// ───────────────────────── بيانات المتجر + واتساب ─────────────────────────

function StoreTab({ merchantId }) {
  const [profile, setProfile] = useState({ shopName: '', ownerWhatsapp: '', address: '', storeType: '', currency: DEFAULT_CURRENCY })
  const [saving, setSaving] = useState(false)
  const [connected, setConnected] = useState(null)
  const [saveMsg, setSaveMsg] = useState(null)

  useEffect(() => {
    if (!merchantId) return
    db.getShared('shopProfile', merchantId).then((p) => p && setProfile(p)).catch(() => {})
    whatsapp.isConnected().then((r) => setConnected(!!r?.connected)).catch(() => setConnected(false))
  }, [merchantId])

  async function save() {
    setSaving(true); setSaveMsg(null)
    try {
      await db.upsertShared('shopProfile', profile, merchantId, { visibleTo: 'public' })
      // نفس رقم المتجر يُستخدم كحساب واتساب التاجر في وحدة WhatsApp AI
      if (profile.ownerWhatsapp) await saveWaAccount(merchantId, profile.ownerWhatsapp)
      setSaveMsg({ ok: true, text: 'تم حفظ بيانات المتجر' })
    } catch (e) {
      setSaveMsg({ ok: false, text: e?.message || 'تعذّر الحفظ — تحقق من الاتصال' })
    } finally {
      setSaving(false)
    }
  }

  const activeType = getStoreType(profile.storeType)

  return (
    <>
      <div className="card-surface rounded-2xl p-5 mb-5">
        <h3 className="text-white font-bold mb-1">قسم المتجر</h3>
        <p className="text-white/40 text-xs leading-relaxed mb-3">
          اختر القسم الذي يناسب نشاطك — سيتغيّر شكل متجرك، تصنيفات المنتجات، وحقول الإضافة، وصفحة العملاء تلقائياً حسب اختيارك.
        </p>
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2.5">
          {STORE_TYPES.map((t) => {
            const Icon = t.icon
            const active = profile.storeType === t.id
            return (
              <button
                key={t.id}
                onClick={() => setProfile({ ...profile, storeType: t.id })}
                style={active ? { borderColor: t.accent, backgroundColor: t.accent + '22' } : undefined}
                className={`rounded-2xl p-3 flex flex-col items-center gap-2 border transition-colors ${active ? '' : 'border-white/10 bg-white/5 hover:bg-white/10'}`}
              >
                <Icon size={20} style={{ color: t.accent }} />
                <span className={`text-xs font-bold ${active ? 'text-white' : 'text-white/60'}`}>{t.label}</span>
              </button>
            )
          })}
        </div>
        <div className="mt-4 rounded-xl bg-white/5 p-3">
          <p className="text-white/70 text-xs font-bold">{activeType.label}</p>
          <p className="text-white/35 text-[11px] mt-1">{activeType.tagline}</p>
          <p className="text-white/30 text-[11px] mt-1.5">التصنيفات: {activeType.categories.join('، ')}</p>
        </div>
      </div>

      <div className="card-surface rounded-2xl p-5 mb-5">
        <h3 className="text-white font-bold mb-1">عملة المتجر</h3>
        <p className="text-white/40 text-xs leading-relaxed mb-3">
          العملة المختارة تُطبّق على كل المبالغ في التطبيق: الديون، كشوف الحساب، أسعار المنتجات، الطلبات، وروابط الدفع.
        </p>
        <div className="grid grid-cols-3 gap-2.5">
          {CURRENCIES.map((c) => {
            const active = (profile.currency || DEFAULT_CURRENCY) === c.code
            return (
              <button
                key={c.code}
                onClick={() => setProfile({ ...profile, currency: c.code })}
                className={`rounded-2xl p-3 flex flex-col items-center gap-1 border transition-colors ${active ? 'border-primary bg-primary/15' : 'border-white/10 bg-white/5 hover:bg-white/10'}`}
              >
                <span className={`font-display font-900 text-lg ${active ? 'text-primary' : 'text-white/60'}`}>{c.symbol}</span>
                <span className={`text-[11px] font-bold text-center leading-tight ${active ? 'text-white' : 'text-white/50'}`}>{c.label}</span>
                <span className="text-white/25 text-[10px]">{c.code}</span>
              </button>
            )
          })}
        </div>
        <p className="text-white/30 text-[11px] mt-3">
          مثال على التنسيق: {getCurrency(profile.currency).decimals > 0 ? '1,250.50' : '1,250'} {getCurrency(profile.currency).symbol}
        </p>
      </div>

      <div className="card-surface rounded-2xl p-5 mb-5">
        <h3 className="text-white font-bold mb-3">بيانات المتجر</h3>
        <div className="flex flex-col gap-3">
          <input
            value={profile.shopName || ''}
            onChange={(e) => setProfile({ ...profile, shopName: e.target.value })}
            placeholder="اسم المتجر"
            className="bg-white/5 rounded-xl px-4 py-3 text-white text-sm outline-none placeholder:text-white/30"
          />
          <input
            value={profile.address || ''}
            onChange={(e) => setProfile({ ...profile, address: e.target.value })}
            placeholder="عنوان المتجر (المدينة / الحي)"
            className="bg-white/5 rounded-xl px-4 py-3 text-white text-sm outline-none placeholder:text-white/30"
          />
          <input
            value={profile.ownerWhatsapp || ''}
            onChange={(e) => setProfile({ ...profile, ownerWhatsapp: e.target.value })}
            placeholder="رقم واتساب المتجر (بصيغة دولية بدون +)"
            className="bg-white/5 rounded-xl px-4 py-3 text-white text-sm outline-none placeholder:text-white/30"
          />
          <button onClick={save} disabled={saving} className="bg-primary text-[rgb(8,24,22)] font-bold py-3 rounded-xl active:scale-95 transition-transform disabled:opacity-50 flex items-center justify-center gap-2">
            {saving && <Loader2 size={15} className="animate-spin" />} حفظ
          </button>
          {saveMsg && (
            <p className={`text-xs flex items-center gap-1 ${saveMsg.ok ? 'text-primary' : 'text-red-300'}`}>
              {saveMsg.ok ? <CheckCircle2 size={13} /> : <AlertTriangle size={13} />} {saveMsg.text}
            </p>
          )}
        </div>
      </div>

      <div className="card-surface rounded-2xl p-5 mb-5">
        <div className="flex items-center gap-2 mb-2">
          <MessageCircle size={18} className="text-primary" />
          <h3 className="text-white font-bold">ربط واتساب الأعمال</h3>
        </div>
        <p className="text-white/40 text-xs leading-relaxed mb-3">
          الرقم الذي تكتبه هنا هو رقم متجرك — تُفتح منه محادثة واتساب مباشرة من جوالك أو واتساب ويب عندما تضغط "إرسال كشف حساب" أو "رابط دفع" أو "رد" لأي عميل، بحيث تصل الرسالة من رقمك الخاص أنت.
        </p>
        <p className="text-white/40 text-xs leading-relaxed mb-3">
          إشعارات الدفع الإلكتروني التلقائية فقط (تأكيد استلام دفعة أونلاين دون تدخلك) تصل عبر رقم واتساب الأعمال المركزي للتطبيق — حالته أدناه:
        </p>
        {connected === null ? (
          <p className="text-white/30 text-xs">جارِ التحقق…</p>
        ) : connected ? (
          <div className="flex items-center gap-2 text-primary text-sm font-bold">
            <CheckCircle2 size={16} /> الرقم المركزي مربوط ويعمل
          </div>
        ) : (
          <div className="flex items-center gap-2 text-red-400 text-sm font-bold">
            <XCircle size={16} /> الرقم المركزي غير مربوط بعد من قِبل مالك التطبيق — إشعارات الدفع التلقائية ستكون معطّلة حتى يربطه.
          </div>
        )}
      </div>
    </>
  )
}

// ───────────────────────── مساعد المتجر الذكي ─────────────────────────

function AssistantTab({ merchantId }) {
  const [cfg, setCfg] = useState({ ...DEFAULT_ASSISTANT })
  const [shopName, setShopName] = useState('')
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [msg, setMsg] = useState(null)

  useEffect(() => {
    if (!merchantId) return
    getAssistantConfig(merchantId).then((c) => { setCfg(c); setLoading(false) }).catch(() => setLoading(false))
    db.getShared('shopProfile', merchantId).then((p) => setShopName(p?.shopName || '')).catch(() => {})
  }, [merchantId])

  async function save() {
    setSaving(true); setMsg(null)
    try {
      await saveAssistantConfig(merchantId, cfg)
      setMsg({ ok: true, text: 'تم حفظ إعدادات المساعد' })
    } catch (e) {
      setMsg({ ok: false, text: e?.message || 'تعذّر الحفظ — تحقق من الاتصال' })
    } finally {
      setSaving(false)
    }
  }

  const field = (k) => ({
    value: cfg[k] || '',
    onChange: (e) => setCfg({ ...cfg, [k]: e.target.value }),
  })

  if (loading) return <p className="text-white/30 text-sm text-center py-10">جارِ التحميل…</p>

  return (
    <>
      <div className="card-surface rounded-2xl p-5 mb-5">
        <div className="flex items-center gap-2 mb-2">
          <Bot size={18} className="text-[rgb(var(--color-secondary))]" />
          <h3 className="text-white font-bold">المساعد الذكي داخل متجرك</h3>
        </div>
        <p className="text-white/40 text-xs leading-relaxed mb-4">
          يظهر زر «اسأل المساعد» داخل كتالوجك العام، فيجيب عملاءك عن المنتجات والأسعار والتوفر، يرشّح لهم ما يناسب ميزانيتهم،
          يضيف المنتجات إلى طلبهم، ويحوّل من يطلب التواصل إلى عميل محتمل في صفحة العملاء. لا يجيب إلا من بيانات متجرك المكتوبة هنا وفي قائمة منتجاتك.
        </p>
        <label className="flex items-center justify-between bg-white/5 rounded-xl px-4 py-3">
          <span className="text-white text-sm font-bold">تفعيل المساعد في المتجر العام</span>
          <input
            type="checkbox"
            checked={cfg.enabled !== false}
            onChange={(e) => setCfg({ ...cfg, enabled: e.target.checked })}
            className="w-5 h-5 accent-[rgb(var(--color-primary))]"
          />
        </label>
      </div>

      <div className="card-surface rounded-2xl p-5 mb-5">
        <h3 className="text-white font-bold mb-3">ما الذي يعرفه المساعد عن متجرك</h3>
        <div className="flex flex-col gap-3">
          <div>
            <p className="text-white/40 text-[11px] mb-1.5">رسالة الترحيب (اختياري)</p>
            <textarea {...field('greeting')} rows={2} placeholder={defaultGreeting(shopName)} className="w-full bg-white/5 rounded-xl px-4 py-3 text-white text-sm outline-none placeholder:text-white/25 resize-none" />
          </div>
          <div>
            <p className="text-white/40 text-[11px] mb-1.5">نبذة عن المتجر وما يميّزه</p>
            <textarea {...field('about')} rows={3} placeholder="مثال: متجر متخصص في القهوة المختصة، نحمّص أسبوعياً ونوصل داخل المدينة." className="w-full bg-white/5 rounded-xl px-4 py-3 text-white text-sm outline-none placeholder:text-white/25 resize-none" />
          </div>
          <div>
            <p className="text-white/40 text-[11px] mb-1.5">سياسة التوصيل</p>
            <textarea {...field('shipping')} rows={2} placeholder="مثال: التوصيل داخل المدينة خلال 24 ساعة برسوم 15، وخارجها 2-4 أيام." className="w-full bg-white/5 rounded-xl px-4 py-3 text-white text-sm outline-none placeholder:text-white/25 resize-none" />
          </div>
          <div>
            <p className="text-white/40 text-[11px] mb-1.5">سياسة الاستبدال والاسترجاع</p>
            <textarea {...field('returns')} rows={2} placeholder="مثال: الاستبدال خلال 3 أيام بشرط أن يكون المنتج بحالته الأصلية." className="w-full bg-white/5 rounded-xl px-4 py-3 text-white text-sm outline-none placeholder:text-white/25 resize-none" />
          </div>
          <div>
            <p className="text-white/40 text-[11px] mb-1.5">سياسة الدفع</p>
            <textarea {...field('payment')} rows={2} placeholder="مثال: الدفع عند الاستلام أو تحويل بنكي أو رابط دفع إلكتروني." className="w-full bg-white/5 rounded-xl px-4 py-3 text-white text-sm outline-none placeholder:text-white/25 resize-none" />
          </div>
          <div>
            <p className="text-white/40 text-[11px] mb-1.5">أسئلة شائعة (سؤال وجواب في كل سطر)</p>
            <textarea {...field('faq')} rows={4} placeholder={'مثال:\nهل لديكم فروع؟ — نعم، فرع واحد في حي النزهة.\nهل يمكن الطلب بالجملة؟ — نعم، تواصل معنا لتسعير الجملة.'} className="w-full bg-white/5 rounded-xl px-4 py-3 text-white text-sm outline-none placeholder:text-white/25 resize-none" />
          </div>
          <button onClick={save} disabled={saving} className="bg-primary text-[rgb(8,24,22)] font-bold py-3 rounded-xl active:scale-95 transition-transform disabled:opacity-50 flex items-center justify-center gap-2">
            {saving && <Loader2 size={15} className="animate-spin" />} حفظ إعدادات المساعد
          </button>
          {msg && (
            <p className={`text-xs flex items-center gap-1 ${msg.ok ? 'text-primary' : 'text-red-300'}`}>
              {msg.ok ? <CheckCircle2 size={13} /> : <AlertTriangle size={13} />} {msg.text}
            </p>
          )}
          <p className="text-white/25 text-[11px] leading-relaxed">
            المساعد لا يذكر أي سعر أو منتج غير موجود في كتالوجك، وإذا لم تكن المعلومة مكتوبة هنا يخبر العميل بأنها غير متوفرة ويعرض عليه التواصل معك.
          </p>
        </div>
      </div>
    </>
  )
}

// ───────────────────────── الخطط والاشتراكات (المالك فقط) ─────────────────────────

const DEFAULT_PLANS = [
  { id: 'basic', name: 'أساسي', price: '0', currency: SUBSCRIPTION_CURRENCY, features: ['حتى 30 عميل', 'إدارة ديون', 'كتالوج منتجات'], highlight: false },
  { id: 'pro', name: 'احترافي', price: '129', currency: SUBSCRIPTION_CURRENCY, features: ['كل المميزات', 'عدة موظفين', 'تقارير متقدمة'], highlight: false },
]

function PlansTab() {
  const { data: plans, loading } = useLiveShared('plans', { order: 'createdAt' })
  const [editing, setEditing] = useState(null)
  const [seeded, setSeeded] = useState(false)

  useEffect(() => {
    if (!loading && plans && plans.length === 0 && !seeded) {
      setSeeded(true)
      DEFAULT_PLANS.forEach((p) => {
        const { id, ...rest } = p
        db.upsertShared('plans', rest, id).catch(() => {})
      })
    }
  }, [loading, plans, seeded])

  async function remove(id) {
    if (confirm('حذف هذه الباقة؟')) await db.deleteShared('plans', id)
  }

  const list = plans && plans.length > 0 ? plans : DEFAULT_PLANS

  return (
    <div>
      <div className="flex items-center justify-between mb-3">
        <p className="text-white/40 text-xs">هذه الباقات هي ما يراه أي حساب آخر يريد الاشتراك ليصبح تاجراً على هذا التطبيق. عدّل الأسعار والمميزات كما تريد.</p>
        <button onClick={() => setEditing({})} className="flex items-center gap-1 text-primary text-sm font-bold shrink-0">
          <Plus size={16} /> باقة جديدة
        </button>
      </div>

      <div className="grid md:grid-cols-3 gap-3">
        {list.map((t) => (
          <div key={t.id} className={`rounded-2xl p-5 relative ${t.highlight ? 'bg-primary/15 border border-primary/40' : 'card-surface'}`}>
            <div className="absolute top-3 left-3 flex gap-1.5">
              <button onClick={() => setEditing(t)} className="bg-black/30 rounded-full p-1.5"><Pencil size={12} className="text-white/70" /></button>
              <button onClick={() => remove(t.id)} className="bg-black/30 rounded-full p-1.5"><Trash2 size={12} className="text-white/70" /></button>
            </div>
            <p className="text-white font-display font-800">{t.name}</p>
            <p className="text-2xl font-display font-900 text-[rgb(var(--color-secondary))] my-2">
              {t.price}<span className="text-xs text-white/40 font-normal"> {t.currency || SUBSCRIPTION_CURRENCY} / {t.durationDays || 30} يوم</span>
            </p>
            <p className="text-white/35 text-[11px] leading-relaxed">
              <span>{planPreviewLabel(t)}</span>
              <br />
              <span className="text-white/60 font-bold">{formatDateTime(addDays(new Date(), t.durationDays || 30))}</span>
            </p>
            <ul className="flex flex-col gap-1.5 mt-3">
              {(t.features || []).map((f, i) => (
                <li key={i} className="text-white/60 text-xs flex items-center gap-1.5">
                  <CheckCircle2 size={12} className="text-primary shrink-0" /> {f}
                </li>
              ))}
            </ul>
            {t.status === 'inactive' && <p className="text-white/30 text-[11px] mt-2">معطّلة — غير مرئية للتجار</p>}
            {HIDDEN_PLAN_IDS.includes(t.id) && (
              <p className="text-yellow-300/70 text-[11px] mt-2 leading-relaxed">باقة ملغاة — لم تعد تظهر للتجار. يمكنك حذفها نهائياً من زر الحذف بالأعلى.</p>
            )}
            {!HIDDEN_PLAN_IDS.includes(t.id) && !(parseFloat(t.price) > 0) && (
              <p className="text-primary/70 text-[11px] mt-2 leading-relaxed">مجانية — تُمنح مرة واحدة فقط لكل تاجر، وبعد انتهائها يتوقف التطبيق حتى الاشتراك في باقة مدفوعة.</p>
            )}
          </div>
        ))}
      </div>

      {editing && (
        <PlanModal
          plan={editing}
          onClose={() => setEditing(null)}
          onSave={async (data, id) => {
            await db.upsertShared('plans', data, id || undefined)
            setEditing(null)
          }}
        />
      )}
    </div>
  )
}

function planPreviewLabel(plan) {
  const days = plan.durationDays || 30
  return 'المدة: ' + days + ' يوم — باقة تُفعّل الآن تنتهي في:'
}

function PlanModal({ plan, onClose, onSave }) {
  const [name, setName] = useState(plan.name || '')
  const [price, setPrice] = useState(plan.price ?? '')
  const [currency, setCurrency] = useState(plan.currency || SUBSCRIPTION_CURRENCY)
  const [featuresText, setFeaturesText] = useState((plan.features || []).join('\n'))
  const [highlight, setHighlight] = useState(!!plan.highlight)
  const [durationDays, setDurationDays] = useState(plan.durationDays ?? 30)
  const [status, setStatus] = useState(plan.status || 'active')

  function save() {
    if (!name) return
    const features = featuresText.split('\n').map((f) => f.trim()).filter(Boolean)
    onSave({ name, price, currency, features, highlight, durationDays: parseInt(durationDays, 10) || 30, status }, plan.id)
  }

  return (
    <div className="fixed inset-0 bg-black/50 z-40 flex items-end md:items-center justify-center" style={{ height: 'var(--visual-height, 100dvh)' }}>
      <div className="w-full md:max-w-sm bg-[rgb(14,34,31)] rounded-t-3xl md:rounded-3xl p-6 overflow-y-auto" style={{ maxHeight: 'calc(var(--visual-height, 100dvh) - 2rem)' }}>
        <div className="flex justify-between items-center mb-4">
          <h3 className="font-display font-800 text-white">{plan.id ? 'تعديل الباقة' : 'باقة جديدة'}</h3>
          <button onClick={onClose}><X className="text-white/50" size={20} /></button>
        </div>
        <div className="flex flex-col gap-3">
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder="اسم الباقة" className="bg-white/5 rounded-xl px-4 py-3 text-white text-sm outline-none placeholder:text-white/30" />
          <div className="flex gap-2">
            <input value={price} onChange={(e) => setPrice(e.target.value)} type="number" placeholder="السعر" className="flex-1 bg-white/5 rounded-xl px-4 py-3 text-white text-sm outline-none placeholder:text-white/30" />
            <select value={currency} onChange={(e) => setCurrency(e.target.value)} className="w-32 bg-white/5 rounded-xl px-4 py-3 text-white text-sm outline-none">
              {CURRENCIES.map((c) => (
                <option key={c.code} value={c.symbol} className="bg-[rgb(14,34,31)]">{c.symbol} — {c.short}</option>
              ))}
            </select>
          </div>
          <div className="flex gap-2">
            <input value={durationDays} onChange={(e) => setDurationDays(e.target.value)} type="number" placeholder="مدة الاشتراك (يوم)" className="flex-1 bg-white/5 rounded-xl px-4 py-3 text-white text-sm outline-none placeholder:text-white/30" />
            <select value={status} onChange={(e) => setStatus(e.target.value)} className="w-32 bg-white/5 rounded-xl px-4 py-3 text-white text-sm outline-none">
              <option value="active" className="bg-[rgb(14,34,31)]">نشطة</option>
              <option value="inactive" className="bg-[rgb(14,34,31)]">معطّلة</option>
            </select>
          </div>
          <textarea
            value={featuresText}
            onChange={(e) => setFeaturesText(e.target.value)}
            placeholder={'ميزة في كل سطر\nمثال:\nعملاء غير محدودين\nتقارير متقدمة'}
            rows={5}
            className="bg-white/5 rounded-xl px-4 py-3 text-white text-sm outline-none placeholder:text-white/30 resize-none"
          />
          <label className="flex items-center gap-2 text-white/60 text-sm">
            <input type="checkbox" checked={highlight} onChange={(e) => setHighlight(e.target.checked)} className="accent-[rgb(var(--color-primary))]" />
            إبراز هذه الباقة (الأكثر شيوعاً)
          </label>
          <p className="text-white/25 text-[11px] leading-relaxed">
            ملاحظة: يتم تحصيل الاشتراكات المدفوعة بالدولار الأمريكي عبر حساب الدفع المرتبط بالتطبيق، بغض النظر عن العملة المعروضة هنا.
          </p>
          <button onClick={save} className="bg-primary text-[rgb(8,24,22)] font-bold py-3 rounded-xl mt-1 active:scale-95 transition-transform">
            حفظ الباقة
          </button>
        </div>
      </div>
    </div>
  )
}

// ───────────── (دُمجت شاشة «اشتراكي» مع «الاشتراك والتفعيل» في تبويب واحد) ─────────────

// ───────────────────────── المستخدمون (العملاء) ─────────────────────────

function MerchantAccountsPanel() {
  const { data: accounts, loading } = useMerchantAccounts()
  const { data: shops } = useLiveShared('shopProfile', { limit: 1000 })
  const [q, setQ] = useState('')

  const shopById = {}
  for (const s of shops || []) shopById[s.id] = s

  const fmtDate = (v) => {
    if (!v) return '—'
    try { return new Date(v).toLocaleString('ar', { dateStyle: 'medium', timeStyle: 'short' }) } catch { return '—' }
  }

  const list = (accounts || []).filter((a) => {
    if (!q) return true
    const t = q.toLowerCase()
    const shop = shopById[a.id]
    return (a.displayName || '').toLowerCase().includes(t)
      || (a.email || '').toLowerCase().includes(t)
      || (shop?.name || '').toLowerCase().includes(t)
  })

  return (
    <div className="mb-6">
      <div className="flex items-center justify-between mb-3">
        <h3 className="text-white font-bold text-sm flex items-center gap-2">
          <Users size={15} className="text-primary" /> التجار المسجّلون في التطبيق
        </h3>
        <span className="text-white/40 text-xs font-bold">{accounts?.length || 0}</span>
      </div>
      <p className="text-white/30 text-[11px] leading-relaxed mb-3">
        كل حساب سجّل دخوله إلى «تاجرلي» يظهر هنا باسمه وبريده وآخر ظهور له. لا تظهر هذه القائمة لأي تاجر آخر.
      </p>

      {(accounts?.length || 0) > 6 && (
        <div className="card-surface rounded-2xl px-4 py-2.5 mb-3 flex items-center gap-2">
          <Search size={15} className="text-white/30" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="ابحث باسم التاجر أو المتجر أو البريد" className="flex-1 bg-transparent outline-none text-white text-sm placeholder:text-white/30" />
        </div>
      )}

      {loading && !accounts?.length ? (
        <p className="text-white/30 text-sm text-center py-6">جارِ التحميل…</p>
      ) : list.length === 0 ? (
        <p className="text-white/30 text-sm text-center py-6">لم يسجّل أي تاجر دخوله بعد.</p>
      ) : (
        <div className="flex flex-col gap-2">
          {list.map((a) => {
            const shop = shopById[a.id]
            return (
              <div key={a.id} className="card-surface rounded-xl px-4 py-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-white font-bold text-sm truncate">{a.displayName || 'تاجر بدون اسم'}</p>
                    <p className="text-white/30 text-xs truncate">{a.email || 'بدون بريد'}</p>
                    {shop?.name && (
                      <p className="text-primary/70 text-[11px] mt-1 flex items-center gap-1">
                        <Store size={11} /> {shop.name}
                      </p>
                    )}
                  </div>
                  <div className="text-left shrink-0">
                    <p className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-primary/15 text-primary inline-block">تاجر</p>
                    <p className="text-white/30 text-[10px] mt-1">آخر ظهور: {fmtDate(a.lastSeenAt)}</p>
                  </div>
                </div>
              </div>
            )
          })}
        </div>
      )}

      <div className="h-px bg-white/10 mt-6" />
    </div>
  )
}

function UsersTab({ merchantId, isOwner }) {
  const { data: customers, loading: lc } = useLive('customers', { limit: 1000 })
  const { data: leads, loading: ll } = useLiveShared('leads', { filters: { merchantId } })
  const [q, setQ] = useState('')

  const people = [
    ...(customers || []).map((c) => ({ id: 'c' + c.id, name: c.name, phone: c.phone, type: 'عميل دين', extra: `الرصيد: ${c.balance || 0}` })),
    ...(leads || []).map((l) => ({ id: 'l' + l.id, name: l.name, phone: l.phone, type: 'عميل محتمل', extra: l.status || 'جديد' })),
  ].filter((p) => !q || p.name?.toLowerCase().includes(q.toLowerCase()) || p.phone?.includes(q))

  return (
    <div>
      {isOwner && <MerchantAccountsPanel />}

      {isOwner && (
        <h3 className="text-white font-bold text-sm mb-3 flex items-center gap-2">
          <Users size={15} className="text-[rgb(var(--color-secondary))]" /> عملاء متجري
        </h3>
      )}

      <div className="grid grid-cols-2 gap-3 mb-4">
        <div className="card-surface rounded-2xl p-4 text-center">
          <p className="text-2xl font-display font-900 text-primary">{customers?.length || 0}</p>
          <p className="text-white/40 text-xs mt-1">عملاء الديون</p>
        </div>
        <div className="card-surface rounded-2xl p-4 text-center">
          <p className="text-2xl font-display font-900 text-[rgb(var(--color-secondary))]">{leads?.length || 0}</p>
          <p className="text-white/40 text-xs mt-1">عملاء محتملون</p>
        </div>
      </div>

      <div className="card-surface rounded-2xl px-4 py-2.5 mb-4 flex items-center gap-2">
        <Search size={15} className="text-white/30" />
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="ابحث بالاسم أو الرقم" className="flex-1 bg-transparent outline-none text-white text-sm placeholder:text-white/30" />
      </div>

      {(lc || ll) && people.length === 0 ? (
        <p className="text-white/30 text-sm text-center py-6">جارِ التحميل…</p>
      ) : people.length === 0 ? (
        <p className="text-white/30 text-sm text-center py-6">لا يوجد مستخدمون بعد.</p>
      ) : (
        <div className="flex flex-col gap-2">
          {people.map((p) => (
            <div key={p.id} className="card-surface rounded-xl px-4 py-3 flex items-center justify-between">
              <div>
                <p className="text-white font-bold text-sm">{p.name || 'بدون اسم'}</p>
                <p className="text-white/30 text-xs">{p.phone || 'بدون رقم'}</p>
              </div>
              <div className="text-left">
                <p className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-white/10 text-white/60 inline-block">{p.type}</p>
                <p className="text-white/30 text-[10px] mt-1">{p.extra}</p>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

// ───────────────────────── المدفوعات (المالك فقط) ─────────────────────────

function PaymentsTab() {
  const [status, setStatus] = useState(null)

  useEffect(() => {
    payments.status().then(setStatus).catch(() => setStatus({ connections: [], available: false }))
  }, [])

  return (
    <div className="card-surface rounded-2xl p-5">
      <div className="flex items-center gap-2 mb-2">
        <Wallet size={18} className="text-primary" />
        <h3 className="text-white font-bold">استقبال المدفوعات الإلكترونية</h3>
      </div>
      <p className="text-white/40 text-xs leading-relaxed mb-4">
        هذا الحساب يستقبل كل المدفوعات الإلكترونية داخل التطبيق — اشتراكات التجار الآخرين، ومدفوعات طلبات وديون عملائهم أيضاً (المنصة تدعم حساب دفع واحد مربوط بالتطبيق ككل). لا تصل الأموال إلى المنصة أبداً.
      </p>

      {status === null ? (
        <p className="text-white/30 text-xs">جارِ التحقق من حالة الربط…</p>
      ) : status.available ? (
        <div className="flex items-center gap-2 text-primary text-sm font-bold mb-3">
          <CheckCircle2 size={16} /> حساب دفع مربوط وجاهز لاستقبال المدفوعات
        </div>
      ) : status.hostedLink ? (
        <div className="flex items-center gap-2 text-yellow-400 text-sm font-bold mb-3">
          <CheckCircle2 size={16} /> رابط دفع بسيط مربوط (بدون تأكيد آلي)
        </div>
      ) : (
        <div className="flex items-center gap-2 text-red-400 text-sm font-bold mb-3">
          <XCircle size={16} /> لم يتم ربط أي حساب دفع بعد
        </div>
      )}

      {status?.connections?.length > 0 && (
        <div className="flex flex-col gap-2 mt-2">
          {status.connections.map((c, i) => (
            <div key={i} className="flex items-center justify-between bg-white/5 rounded-xl px-3 py-2 text-xs">
              <span className="text-white/70 font-bold">{c.method}</span>
              <span className={c.status === 'active' ? 'text-primary' : 'text-white/40'}>{c.status === 'active' ? 'مفعّل' : c.status}</span>
            </div>
          ))}
        </div>
      )}

      {!status?.available && !status?.hostedLink && (
        <p className="text-white/30 text-xs mt-2">للربط أو تغيير وسيلة الدفع، أخبر المساعد في المحادثة وستظهر لك بطاقة ربط جديدة.</p>
      )}
    </div>
  )
}

// ───────────────────────── النسخ الاحتياطي والاستعادة ─────────────────────────

function BackupTab({ merchantId }) {
  const online = useNetwork()
  const [busy, setBusy] = useState(null) // 'export' | 'restore'
  const [progress, setProgress] = useState(null)
  const [msg, setMsg] = useState(null) // { text, ok }
  const [lastBackup, setLastBackup] = useState(null)
  const [pending, setPending] = useState(null) // نسخة مقروءة تنتظر التأكيد
  const [results, setResults] = useState(null)

  function notify(text, ok = true) {
    setMsg({ text, ok })
    setTimeout(() => setMsg(null), 5000)
  }

  async function doExport() {
    setBusy('export'); setResults(null); setProgress(null)
    try {
      const out = await exportBackupToDevice(merchantId, (p) => setProgress(p))
      setLastBackup({ at: out.backup.createdAt, total: backupTotal(out.backup), name: out.name, size: out.size })
      notify('تم إنشاء النسخة الاحتياطية وحفظها على جهازك')
    } catch (e) {
      notify(e?.message || 'تعذّر إنشاء النسخة الاحتياطية', false)
    } finally { setBusy(null); setProgress(null) }
  }

  async function pickFile(e) {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    setResults(null)
    try {
      const backup = await readBackupFile(file)
      setPending(backup)
    } catch (err) {
      notify(err?.message || 'ملف غير صالح', false)
    }
  }

  async function doRestore() {
    const backup = pending
    setPending(null)
    setBusy('restore'); setProgress(null)
    try {
      const res = await restoreBackup(backup, merchantId, (p) => setProgress(p))
      setResults(res)
      const failed = res.filter((r) => r.error)
      notify(failed.length ? `تمت الاستعادة مع ${failed.length} تعذّر — التفاصيل أدناه` : 'تمت استعادة النسخة بنجاح', failed.length === 0)
    } catch (e) {
      notify(e?.message || 'تعذّرت الاستعادة', false)
    } finally { setBusy(null); setProgress(null) }
  }

  return (
    <div>
      {msg && (
        <div className={`rounded-xl px-4 py-3 mb-4 text-sm font-bold ${msg.ok ? 'bg-primary/15 text-primary' : 'bg-red-500/15 text-red-300'}`}>
          {msg.text}
        </div>
      )}

      {!online && (
        <div className="rounded-xl px-4 py-3 mb-4 text-xs bg-white/5 text-white/60 flex items-start gap-2">
          <AlertTriangle size={15} className="text-yellow-400 shrink-0 mt-0.5" />
          أنت غير متصل بالإنترنت — النسخ الاحتياطي والاستعادة يحتاجان اتصالاً.
        </div>
      )}

      <div className="card-surface rounded-2xl p-5 mb-4">
        <div className="flex items-center gap-2 mb-2">
          <Download size={18} className="text-primary" />
          <h3 className="text-white font-bold">إنشاء نسخة احتياطية</h3>
        </div>
        <p className="text-white/40 text-xs leading-relaxed mb-3">
          تُجمع كل بيانات حسابك في ملف واحد يُحفظ على جهازك: العملاء، حركات الديون والمدفوعات، سجل النشاط،
          المنتجات، الطلبات، العملاء المحتملون، روابط الدفع، الحملات ومشاركاتها، بيانات المتجر والإعدادات،
          وإعدادات وسجلات WhatsApp AI. النسخة خاصة بحسابك أنت فقط.
        </p>
        <button
          onClick={doExport}
          disabled={!!busy || !online || !merchantId}
          className="w-full flex items-center justify-center gap-2 bg-primary text-[rgb(8,24,22)] font-bold py-3 rounded-xl active:scale-95 transition-transform disabled:opacity-50"
        >
          {busy === 'export' ? <Loader2 className="animate-spin" size={16} /> : <Download size={16} />}
          {busy === 'export' ? 'جارِ إنشاء النسخة…' : 'إنشاء نسخة وحفظها على الجهاز'}
        </button>
        {busy === 'export' && progress && (
          <p className="text-white/40 text-[11px] mt-2 text-center">{progress.label} — {progress.done}/{progress.total}</p>
        )}
        {lastBackup && (
          <div className="mt-3 rounded-xl bg-white/5 p-3 text-[11px] text-white/50 leading-relaxed">
            آخر نسخة: {new Date(lastBackup.at).toLocaleString('ar')} · {lastBackup.total} سجل ·{' '}
            {Math.max(1, Math.round(lastBackup.size / 1024))} كيلوبايت
            <br />
            الملف: {lastBackup.name}
          </div>
        )}
      </div>

      <div className="card-surface rounded-2xl p-5 mb-4">
        <div className="flex items-center gap-2 mb-2">
          <Upload size={18} className="text-[rgb(var(--color-secondary))]" />
          <h3 className="text-white font-bold">استعادة نسخة احتياطية</h3>
        </div>
        <p className="text-white/40 text-xs leading-relaxed mb-3">
          اختر ملف نسخة أنشأته من هذا الحساب. الاستعادة دمج آمن: تُعاد السجلات بمعرّفاتها الأصلية،
          فلا تتكرر البيانات ولا يُحذف أي سجل موجود حالياً. السجل الذي يحمل نفس المعرّف تُحدَّث بياناته من النسخة.
        </p>
        <label className={`w-full flex items-center justify-center gap-2 font-bold py-3 rounded-xl border border-white/15 text-white/80 cursor-pointer transition-colors ${busy || !online ? 'opacity-50 pointer-events-none' : 'hover:bg-white/5'}`}>
          {busy === 'restore' ? <Loader2 className="animate-spin" size={16} /> : <Upload size={16} />}
          {busy === 'restore' ? 'جارِ الاستعادة…' : 'اختيار ملف نسخة'}
          <input type="file" accept=".json,application/json" onChange={pickFile} className="hidden" disabled={!!busy || !online} />
        </label>
        {busy === 'restore' && progress && (
          <p className="text-white/40 text-[11px] mt-2 text-center">{progress.label} — {progress.done}/{progress.total}</p>
        )}
      </div>

      {results && (
        <div className="card-surface rounded-2xl p-5 mb-4">
          <div className="flex items-center gap-2 mb-3">
            <RotateCcw size={16} className="text-primary" />
            <h3 className="text-white font-bold text-sm">نتيجة الاستعادة</h3>
          </div>
          <div className="flex flex-col gap-1.5">
            {results.map((r) => (
              <div key={r.name} className="flex items-center justify-between gap-2 bg-white/5 rounded-xl px-3 py-2 text-xs">
                <span className="text-white/70 font-bold">{r.label}</span>
                {r.error ? (
                  <span className="text-red-300 text-[11px] text-left">{r.error}</span>
                ) : (
                  <span className="text-primary text-[11px]">{r.restored} / {r.count}</span>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="card-surface rounded-2xl p-5">
        <h3 className="text-white font-bold text-sm mb-2">ما تشمله النسخة</h3>
        <div className="flex flex-wrap gap-1.5">
          {BACKUP_SPEC.map((s) => (
            <span key={s.name} className="text-[11px] text-white/50 bg-white/5 rounded-full px-2.5 py-1">{s.label}</span>
          ))}
        </div>
        <p className="text-white/25 text-[11px] mt-3 leading-relaxed">
          ملاحظات: النسخة لا تشمل حالة اشتراكك أو ترخيصك (تُدار من نظام الاشتراكات)، ولا صور المنتجات نفسها —
          تبقى الصور محفوظة في التطبيق وتُشير إليها النسخة بروابطها. لا يمكن استعادة نسخة تخص حساب تاجر آخر.
        </p>
      </div>

      {pending && (
        <div className="fixed inset-0 bg-black/60 z-40 flex items-end md:items-center justify-center" style={{ height: 'var(--visual-height, 100dvh)' }}>
          <div className="w-full md:max-w-sm bg-[rgb(14,34,31)] rounded-t-3xl md:rounded-3xl p-6 overflow-y-auto" style={{ maxHeight: 'calc(var(--visual-height, 100dvh) - 2rem)' }}>
            <div className="flex justify-between items-center mb-3">
              <h3 className="font-display font-800 text-white">تأكيد الاستعادة</h3>
              <button onClick={() => setPending(null)}><X className="text-white/50" size={20} /></button>
            </div>
            <p className="text-white/50 text-xs leading-relaxed mb-3">
              نسخة بتاريخ {new Date(pending.createdAt).toLocaleString('ar')} تحتوي على {backupTotal(pending)} سجل.
              ستُعاد إلى حسابك بالدمج — بلا حذف وبلا تكرار.
            </p>
            <div className="flex flex-col gap-1 mb-4 max-h-48 overflow-y-auto">
              {BACKUP_SPEC.filter((s) => (pending.counts?.[s.name] || 0) > 0).map((s) => (
                <div key={s.name} className="flex items-center justify-between text-[11px] bg-white/5 rounded-lg px-3 py-1.5">
                  <span className="text-white/60">{s.label}</span>
                  <span className="text-white/40">{pending.counts[s.name]}</span>
                </div>
              ))}
            </div>
            <div className="flex gap-2">
              <button onClick={() => setPending(null)} className="flex-1 border border-white/15 text-white/70 font-bold py-3 rounded-xl">إلغاء</button>
              <button onClick={doRestore} className="flex-1 bg-primary text-[rgb(8,24,22)] font-bold py-3 rounded-xl active:scale-95 transition-transform">استعادة الآن</button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

// ───────────────────────── إعدادات افتراضية ─────────────────────────

function DefaultsTab({ merchantId }) {
  const [profile, setProfile] = useState({
    currency: DEFAULT_CURRENCY,
    autoReplyEnabled: true,
    welcomeMessage: '',
    statementTemplate: '',
    leadQuestions: '',
  })
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (!merchantId) return
    db.getShared('shopProfile', merchantId).then((p) => p && setProfile((prev) => ({ ...prev, ...p }))).catch(() => {})
  }, [merchantId])

  async function save() {
    setSaving(true)
    await db.upsertShared('shopProfile', profile, merchantId, { visibleTo: 'public' })
    setSaving(false)
  }

  return (
    <div className="card-surface rounded-2xl p-5">
      <h3 className="text-white font-bold mb-3">الإعدادات الافتراضية للبوت</h3>
      <p className="text-white/40 text-xs leading-relaxed mb-4">
        هذه القيم تُستخدم كأساس لردود البوت الآلي — رسالة الترحيب، قالب كشف الحساب، وأسئلة تأهيل العملاء المحتملين.
      </p>
      <div className="flex flex-col gap-3">
        <label className="text-white/50 text-xs font-bold -mb-1">عملة المتجر</label>
        <select
          value={profile.currency || DEFAULT_CURRENCY}
          onChange={(e) => setProfile({ ...profile, currency: e.target.value })}
          className="bg-white/5 rounded-xl px-4 py-3 text-white text-sm outline-none"
        >
          {CURRENCIES.map((c) => (
            <option key={c.code} value={c.code} className="bg-[rgb(14,34,31)]">{c.label} ({c.symbol})</option>
          ))}
        </select>

        <label className="text-white/50 text-xs font-bold -mb-1">رسالة الترحيب التلقائية</label>
        <textarea
          value={profile.welcomeMessage || ''}
          onChange={(e) => setProfile({ ...profile, welcomeMessage: e.target.value })}
          rows={2}
          placeholder="مرحباً بك في متجرنا! كيف يمكننا مساعدتك اليوم؟"
          className="bg-white/5 rounded-xl px-4 py-3 text-white text-sm outline-none placeholder:text-white/30 resize-none"
        />

        <label className="text-white/50 text-xs font-bold -mb-1">قالب كشف الحساب</label>
        <textarea
          value={profile.statementTemplate || ''}
          onChange={(e) => setProfile({ ...profile, statementTemplate: e.target.value })}
          rows={3}
          placeholder="مرحباً {name}، كشف حسابك الحالي: {balance} مستحق. يرجى السداد في أقرب وقت."
          className="bg-white/5 rounded-xl px-4 py-3 text-white text-sm outline-none placeholder:text-white/30 resize-none"
        />

        <label className="text-white/50 text-xs font-bold -mb-1">أسئلة تأهيل العملاء المحتملين (سؤال في كل سطر)</label>
        <textarea
          value={profile.leadQuestions || ''}
          onChange={(e) => setProfile({ ...profile, leadQuestions: e.target.value })}
          rows={3}
          placeholder={'ما هي ميزانيتك التقريبية؟\nمتى تنوي الشراء؟'}
          className="bg-white/5 rounded-xl px-4 py-3 text-white text-sm outline-none placeholder:text-white/30 resize-none"
        />

        <label className="flex items-center gap-2 text-white/60 text-sm mt-1">
          <input
            type="checkbox"
            checked={!!profile.autoReplyEnabled}
            onChange={(e) => setProfile({ ...profile, autoReplyEnabled: e.target.checked })}
            className="accent-[rgb(var(--color-primary))]"
          />
          تفعيل الردود الآلية على الأسئلة الشائعة
        </label>

        <button onClick={save} disabled={saving} className="bg-primary text-[rgb(8,24,22)] font-bold py-3 rounded-xl mt-2 active:scale-95 transition-transform disabled:opacity-50">
          حفظ الإعدادات
        </button>
      </div>
    </div>
  )
}
