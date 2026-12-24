/**
 * AI Store Assistant — طبقة البيانات والمنطق للمساعد الذكي داخل متجر كل تاجر.
 *
 * القواعد الأساسية:
 *  - المساعد يعتمد حصراً على بيانات التاجر الحقيقية (المنتجات، الأسعار، بيانات
 *    المتجر، السياسات، الأسئلة الشائعة) — ولا يخترع أي سعر أو منتج أو سياسة.
 *  - العزل بين التجار: كل قراءة وكتابة مقيّدة بـ merchantId، والمحادثات
 *    والعملاء المحتملون تُكتب برؤية user:<merchantId> فلا يقرأها تاجر آخر.
 *  - إعدادات المساعد وثيقة مشتركة عامة (سياسات المتجر معلومات عامة أصلاً)
 *    مفتاحها merchantId، ولا يكتبها إلا التاجر صاحبها.
 */

import { db } from '../lib/db'
import { ai } from '../lib/ai'

export const ASSISTANT_DOC = 'storeAssistant'
export const CONVERSATIONS = 'storeConversations'

export const DEFAULT_ASSISTANT = {
  enabled: true,
  greeting: '',
  about: '',
  shipping: '',
  returns: '',
  payment: '',
  faq: '',
}

const MAX_PRODUCTS_IN_PROMPT = 150
const MAX_TURNS_SENT = 30
const MAX_TURNS_STORED = 24

/* ------------------------------ إعدادات المساعد ----------------------------- */

export async function getAssistantConfig(merchantId) {
  if (!merchantId) return { ...DEFAULT_ASSISTANT }
  try {
    const row = await db.getShared(ASSISTANT_DOC, merchantId)
    return { ...DEFAULT_ASSISTANT, ...(row || {}) }
  } catch {
    return { ...DEFAULT_ASSISTANT }
  }
}

export async function saveAssistantConfig(merchantId, patch) {
  if (!merchantId) throw new Error('لا يمكن الحفظ بدون حساب متجر')
  return db.upsertShared(ASSISTANT_DOC, { ...patch, merchantId }, merchantId)
}

export function defaultGreeting(shopName) {
  return `مرحباً بك في ${shopName || 'متجرنا'} 👋 أنا مساعد المتجر — اسألني عن المنتجات أو الأسعار أو التوفر، أو أخبرني بما تحتاجه وميزانيتك وأقترح عليك المناسب.`
}

/* ------------------------------ بناء سياق المتجر ---------------------------- */

function productLine(p, fmt) {
  const bits = [
    `• ${p.name}`,
    `السعر: ${fmt ? fmt(p.price) : p.price}`,
    p.category ? `التصنيف: ${p.category}` : null,
    p.attr1 ? `خيار: ${p.attr1}` : null,
    p.attr2 ? `خيار: ${p.attr2}` : null,
    p.description ? `الوصف: ${String(p.description).slice(0, 160)}` : null,
  ].filter(Boolean)
  return bits.join(' | ')
}

/**
 * يبني تعليمات المساعد من بيانات التاجر الفعلية فقط.
 */
export function buildSystemPrompt({ profile, type, config, products, fmt, currencyLabel }) {
  const list = (products || []).slice(0, MAX_PRODUCTS_IN_PROMPT)
  const cfg = { ...DEFAULT_ASSISTANT, ...(config || {}) }

  const store = [
    `اسم المتجر: ${profile?.shopName || 'المتجر'}`,
    type?.label ? `نشاط المتجر: ${type.label}` : null,
    profile?.address ? `العنوان: ${profile.address}` : null,
    currencyLabel ? `العملة: ${currencyLabel}` : null,
    cfg.about ? `عن المتجر: ${cfg.about}` : null,
    cfg.shipping ? `سياسة التوصيل: ${cfg.shipping}` : null,
    cfg.returns ? `سياسة الاستبدال والاسترجاع: ${cfg.returns}` : null,
    cfg.payment ? `سياسة الدفع: ${cfg.payment}` : null,
    cfg.faq ? `أسئلة شائعة:\n${cfg.faq}` : null,
  ].filter(Boolean).join('\n')

  const catalog = list.length
    ? list.map((p) => productLine(p, fmt)).join('\n')
    : 'لا توجد منتجات معروضة حالياً.'

  return [
    'أنت مساعد مبيعات ودود يعمل داخل متجر إلكتروني صغير، وتتحدث مع عميل يتصفح المتجر.',
    'تحدث بلغة العميل (العربية افتراضياً)، بأسلوب قصير وواضح ومهذب، وبدون تنسيق أو عناوين.',
    '',
    '### بيانات المتجر (المصدر الوحيد للحقيقة)',
    store || '-',
    '',
    '### قائمة المنتجات المتاحة (الأسعار نهائية كما هي)',
    catalog,
    list.length >= MAX_PRODUCTS_IN_PROMPT ? '(هذه أحدث المنتجات؛ إن سأل العميل عن غيرها اطلب منه اسم المنتج.)' : '',
    '',
    '### قواعد صارمة',
    '- لا تذكر أي منتج أو سعر أو مقاس أو لون أو كمية غير موجود في القائمة أعلاه.',
    '- إذا لم تكن المعلومة موجودة في بيانات المتجر، قل بوضوح إنها غير متوفرة لديك واعرض أن يتواصل العميل مع المتجر.',
    '- لا تَعِد بخصومات أو مواعيد توصيل أو ضمانات غير مذكورة في السياسات أعلاه.',
    '- لا تطلب بيانات بطاقة بنكية أو معلومات دفع حساسة إطلاقاً.',
    '- عند المقارنة أو التوصية، اعتمد على الأسعار والأوصاف المذكورة فقط.',
    '',
    '### إجراءات يمكنك تنفيذها',
    'عندما يوافق العميل على إضافة منتج إلى طلبه، أضف في آخر ردك سطراً منفصلاً بهذه الصيغة تماماً:',
    '[[ADD:اسم المنتج كما هو في القائمة|الكمية]]',
    'وعندما يطلب العميل التحدث مع موظف من المتجر، أضف في آخر ردك سطراً:',
    '[[CONTACT]]',
    'لا تشرح هذه الأسطر ولا تذكرها داخل نص الرسالة، واكتبها فقط عند الحاجة الفعلية.',
  ].filter(Boolean).join('\n')
}

/* --------------------------- تحليل إجراءات المساعد -------------------------- */

export function parseActions(raw) {
  const text = String(raw || '')
  const adds = []
  let contact = false
  const cleaned = text
    .replace(/\[\[ADD:([^\]|]+)\|?\s*(\d+)?\s*\]\]/g, (_, name, qty) => {
      adds.push({ name: String(name).trim(), qty: Math.max(1, parseInt(qty || '1', 10) || 1) })
      return ''
    })
    .replace(/\[\[CONTACT\]\]/g, () => { contact = true; return '' })
    .replace(/\n{3,}/g, '\n\n')
    .trim()
  return { text: cleaned, adds, contact }
}

/** يطابق اسم منتج اقترحه المساعد مع منتج حقيقي في الكتالوج (وإلا يُهمل). */
export function matchProduct(products, name) {
  const key = String(name || '').trim().toLowerCase()
  if (!key) return null
  const all = products || []
  return (
    all.find((p) => String(p.name || '').trim().toLowerCase() === key) ||
    all.find((p) => String(p.name || '').trim().toLowerCase().includes(key)) ||
    all.find((p) => key.includes(String(p.name || '').trim().toLowerCase())) ||
    null
  )
}

/* --------------------------------- المحادثة -------------------------------- */

export async function askAssistant({ system, messages }) {
  const recent = (messages || []).slice(-MAX_TURNS_SENT)
  const { text } = await ai.chat({
    system,
    messages: recent.map((m) => ({ role: m.role, content: m.content })),
  })
  return parseActions(text)
}

export function newSessionId(merchantId) {
  return `conv-${merchantId || 'shop'}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
}

/**
 * يحفظ (أو يحدّث) محادثة المتجر ليتمكن التاجر من متابعة العميل لاحقاً.
 * الرؤية user:<merchantId> — لا يقرأها أي تاجر آخر.
 */
export async function saveConversation({ merchantId, sessionId, messages, interested, status, customerName, customerPhone }) {
  if (!merchantId || !sessionId) return null
  const trimmed = (messages || []).slice(-MAX_TURNS_STORED).map((m) => ({
    role: m.role,
    content: String(m.content || '').slice(0, 600),
  }))
  const lastUser = [...(messages || [])].reverse().find((m) => m.role === 'user')
  return db.upsertShared(
    CONVERSATIONS,
    {
      merchantId,
      sessionId,
      transcript: trimmed,
      turns: (messages || []).length,
      lastMessage: String(lastUser?.content || '').slice(0, 200),
      interested: (interested || []).slice(0, 12),
      status: status || 'browsing',
      customerName: customerName || null,
      customerPhone: customerPhone || null,
      updatedAt: new Date().toISOString(),
    },
    sessionId,
    { groupId: 'key:shop', visibleTo: `user:${merchantId}` },
  )
}

/** طلب التواصل مع موظف → عميل محتمل حقيقي في نظام «تاجرلي». */
export async function submitAssistantLead({ merchantId, name, phone, interest }) {
  if (!merchantId) throw new Error('المتجر غير معروف')
  if (!name?.trim() || !phone?.trim()) throw new Error('الاسم ورقم واتساب مطلوبان')
  return db.insertShared(
    'leads',
    {
      name: name.trim(),
      phone: phone.trim(),
      interest: (interest || '').slice(0, 400),
      budget: '',
      timeline: '',
      status: 'new',
      source: 'ai_assistant',
      merchantId,
    },
    undefined,
    { groupId: 'key:shop', visibleTo: `user:${merchantId}` },
  )
}
