import { db } from '../lib/db'
import { ai } from '../lib/ai'
import { getProvider, digits, isValidPhone } from './whatsappProvider'

// ─────────────────────────────────────────────────────────────────────────
// WhatsApp Assistant (one-way, merchant-driven).
//
// Data model — every row carries tenantId + whatsappAccountId + providerType
// explicitly, so a future per-merchant official number (Cloud API) can be
// attached without reshaping any existing data:
//   whatsapp_accounts        tenantId, whatsapp_account_id, provider_type, phone_number, status
//   whatsapp_message_drafts  tenantId, whatsapp_account_id, customer, type, content, status
//   whatsapp_activity_logs   tenantId, customer_id, message_type, message_content,
//                            created_at, opened_at, channel, status
//   whatsapp_campaigns       tenantId, name, audience, generated messages, results
//   waSettings               tenantId store context + policies + assistant preferences
//
// Isolation: these are per-login private collections, so one merchant can never
// read another merchant's rows — the tenantId field is the explicit business key
// on top of that.
// ─────────────────────────────────────────────────────────────────────────

export const MESSAGE_TYPES = {
  debt_reminder: 'تذكير بالدين',
  statement: 'كشف الحساب',
  order_confirm: 'تأكيد الطلب',
  invoice: 'إرسال الفاتورة',
  payment_notice: 'إشعار الدفع',
  product_offer: 'عرض منتج',
  followup: 'متابعة العميل',
  welcome: 'ترحيب',
  marketing: 'رسالة تسويقية',
  custom: 'رسالة مخصصة',
}

export const TONES = {
  formal: 'رسمي',
  friendly: 'ودود',
  brief: 'مختصر',
  professional: 'احترافي',
}

export const LANGUAGES = { ar: 'العربية', en: 'English' }

export const ACTIVITY_STATUS = { draft: 'مسودة', prepared: 'جاهزة', opened: 'فُتحت في واتساب' }

const SETTINGS_ID = 'settings'

export function accountIdFor(tenantId) {
  return `wa-${tenantId || 'local'}`
}

const DEFAULT_SETTINGS = {
  agentEnabled: true,
  openMode: 'auto',      // auto = wa.me | app = whatsapp:// (تطبيق واتساب/الأعمال المثبّت)
  tone: 'friendly',
  language: 'ar',
  description: '',
  policies: { shipping: '', returns: '', payment: '' },
  workHours: { start: '09:00', end: '21:00', days: ['sun', 'mon', 'tue', 'wed', 'thu'] },
}

export async function getWaSettings() {
  const s = await db.get('waSettings', SETTINGS_ID)
  if (!s) return { ...DEFAULT_SETTINGS }
  return {
    ...DEFAULT_SETTINGS,
    ...s,
    workHours: { ...DEFAULT_SETTINGS.workHours, ...(s.workHours || {}) },
    policies: { ...DEFAULT_SETTINGS.policies, ...(s.policies || {}) },
  }
}

export async function saveWaSettings(tenantId, patch) {
  return db.upsert('waSettings', { ...patch, tenantId }, SETTINGS_ID)
}

// ───────────────────────── حساب واتساب التاجر ─────────────────────────

export async function getWaAccount(tenantId) {
  const id = accountIdFor(tenantId)
  const row = await db.get('whatsapp_accounts', id)
  if (row) return row
  return {
    id,
    tenantId,
    whatsapp_account_id: id,
    provider_type: 'native',
    phone_number: '',
    status: 'disconnected',
  }
}

export async function saveWaAccount(tenantId, phoneNumber) {
  const id = accountIdFor(tenantId)
  const phone = digits(phoneNumber)
  if (phone && !isValidPhone(phone)) throw new Error('رقم واتساب غير صالح — أدخله بصيغة دولية بدون +')
  const row = {
    tenantId,
    whatsapp_account_id: id,
    provider_type: 'native',
    phone_number: phone,
    status: phone ? 'active' : 'disconnected',
    updatedAt: new Date().toISOString(),
  }
  await db.upsert('whatsapp_accounts', row, id)
  return { id, ...row }
}

// ───────────────────────── السجلات ─────────────────────────

export async function saveDraft({ tenantId, customerId, customerName, phone, messageType, content, tone, language }) {
  return db.insert('whatsapp_message_drafts', {
    tenantId,
    whatsapp_account_id: accountIdFor(tenantId),
    provider_type: 'native',
    customer_id: customerId || null,
    customer_name: customerName || null,
    phone_number: digits(phone) || null,
    message_type: messageType,
    message_content: content,
    tone: tone || null,
    language: language || 'ar',
    status: 'draft',
    created_at: new Date().toISOString(),
  })
}

export async function logActivity({ tenantId, customerId, customerName, phone, messageType, content, status, channel, campaignId }) {
  return db.insert('whatsapp_activity_logs', {
    tenantId,
    whatsapp_account_id: accountIdFor(tenantId),
    provider_type: 'native',
    customer_id: customerId || null,
    customer_name: customerName || null,
    phone_number: digits(phone) || null,
    message_type: messageType,
    message_content: content,
    campaign_id: campaignId || null,
    channel: channel || 'whatsapp_native',
    status: status || 'prepared',
    created_at: new Date().toISOString(),
    opened_at: status === 'opened' ? new Date().toISOString() : null,
  })
}

/** Log one AI decision/action for the audit trail. */
export async function logAiAction({ tenantId, action, reason, dataUsed, result, status }) {
  return db.insert('aiActions', {
    tenantId,
    whatsapp_account_id: accountIdFor(tenantId),
    action,
    reason,
    dataUsed: typeof dataUsed === 'string' ? dataUsed : JSON.stringify(dataUsed || {}).slice(0, 800),
    result,
    status,
    timestamp: new Date().toISOString(),
  })
}

// ───────────────────────── فتح واتساب ─────────────────────────

/**
 * Opens WhatsApp with the recipient + message prefilled, then records the
 * activity as "opened". NEVER records "sent" — only the merchant knows whether
 * they pressed send inside WhatsApp.
 * Must be called directly from a click handler (no awaits before it).
 */
export function openInWhatsApp({ tenantId, account, settings, customer, messageType, content }) {
  const provider = getProvider(account?.provider_type || 'native')
  const res = provider.open({ phone: customer?.phone, text: content, mode: settings?.openMode || 'auto' })
  // fire-and-forget: the tab may navigate to WhatsApp immediately
  logActivity({
    tenantId,
    customerId: customer?.id,
    customerName: customer?.name,
    phone: customer?.phone,
    messageType,
    content,
    status: 'opened',
    channel: res.channel,
  }).catch(() => {})
  return res
}

// ───────────────────────── توليد الرسائل ─────────────────────────

export function storeContext({ profile, settings, currencyLabel }) {
  return [
    `اسم المتجر: ${profile?.shopName || 'المتجر'}`,
    `عملة المتجر: ${currencyLabel || ''}`,
    `العنوان: ${profile?.address || '-'}`,
    `وصف المتجر: ${settings?.description || '-'}`,
    `ساعات العمل: ${settings?.workHours?.start || '-'} — ${settings?.workHours?.end || '-'}`,
    `سياسة الشحن: ${settings?.policies?.shipping || '-'}`,
    `سياسة الاستبدال: ${settings?.policies?.returns || '-'}`,
    `سياسة الدفع: ${settings?.policies?.payment || '-'}`,
  ].join('\n')
}

/**
 * Generates one WhatsApp message from REAL merchant data only.
 * `facts` is a plain string of verified figures (balance, order, product price…).
 * The model is instructed never to invent prices, balances or promises.
 */
export async function generateMessage({ tenantId, messageType, tone, language, facts, context, extraNote, customerName }) {
  const lang = language === 'en' ? 'English' : 'العربية'
  const prompt = [
    `You are a WhatsApp message writer for a small merchant. Write ONE short WhatsApp message in ${lang}.`,
    `نوع الرسالة: ${MESSAGE_TYPES[messageType] || messageType}`,
    `الأسلوب المطلوب: ${TONES[tone] || 'ودود'}`,
    '',
    'بيانات المتجر:',
    context || '-',
    '',
    'الحقائق المؤكدة من نظام «تاجرلي» (لا تستخدم أي رقم أو معلومة خارج هذه القائمة):',
    facts || '-',
    extraNote ? `\nملاحظة إضافية من التاجر: ${extraNote}` : '',
    '',
    'قواعد صارمة:',
    '- ممنوع اختراع أي سعر أو رصيد أو تاريخ أو منتج أو عرض غير مذكور أعلاه.',
    '- لا تضع أقواس أو حقول فارغة مثل [الاسم]؛ استخدم البيانات المتوفرة فقط.',
    `- خاطب العميل باسمه: ${customerName || ''}`,
    '- اكتب نص الرسالة فقط، بدون مقدمات ولا شرح ولا علامات تنسيق.',
  ].join('\n')

  try {
    const { text } = await ai.run(prompt)
    const content = String(text || '').trim()
    await logAiAction({
      tenantId,
      action: 'generate_message',
      reason: `توليد رسالة "${MESSAGE_TYPES[messageType] || messageType}" للعميل ${customerName || ''}`,
      dataUsed: facts,
      result: 'success',
      status: 'completed',
    })
    return content
  } catch (e) {
    await logAiAction({
      tenantId,
      action: 'generate_message',
      reason: `تعذّر توليد رسالة "${MESSAGE_TYPES[messageType] || messageType}"`,
      dataUsed: facts,
      result: 'failure',
      status: 'error',
    })
    throw e
  }
}
