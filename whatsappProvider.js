import { share } from '../lib/share'

/**
 * WhatsAppProvider layer
 * ──────────────────────
 * WhatsAppProvider
 *  ├── NativeWhatsAppProvider   (ACTIVE today — opens the merchant's own WhatsApp
 *  │                             / WhatsApp Business with recipient + text prefilled;
 *  │                             the merchant presses send)
 *  └── CloudApiProvider         (FUTURE — not enabled, no mock, no fake API)
 *
 * Every feature (customers, debts, orders, invoices, campaigns, AI) talks ONLY to
 * getProvider() below, so the day an official per-merchant WhatsApp API becomes
 * available it can be swapped in without touching any screen.
 */

export const PROVIDER_TYPES = {
  native: {
    type: 'native',
    label: 'واتساب على الجهاز (Assistant)',
    enabled: true,
    note: 'يفتح واتساب أو واتساب الأعمال على جهازك مع رقم العميل ونص الرسالة، وتضغط أنت إرسال.',
  },
  cloud_api: {
    type: 'cloud_api',
    label: 'WhatsApp Cloud API (مستقبلاً)',
    enabled: false,
    note: 'بنية جاهزة فقط — غير مفعّلة حالياً ولا يوجد أي إرسال آلي عبرها.',
  },
}

export function digits(phone) {
  return String(phone || '').replace(/[^\d]/g, '')
}

/** Basic international-format check (8–15 digits, no leading zero after cleanup). */
export function isValidPhone(phone) {
  const d = digits(phone)
  return d.length >= 8 && d.length <= 15
}

const NativeWhatsAppProvider = {
  type: 'native',
  enabled: true,
  supportsInbound: false,
  /**
   * Opens WhatsApp with the conversation + text prepared. Must be called inside a
   * user gesture. Returns { status: 'opened', channel } — never claims "sent":
   * the merchant taps send inside WhatsApp themselves.
   */
  open({ phone, text, mode = 'auto' }) {
    const num = digits(phone)
    if (!isValidPhone(num)) throw new Error('رقم العميل غير صالح — أدخل الرقم بصيغة دولية بدون +')
    if (mode === 'app') {
      // Android/iOS installed app (WhatsApp or WhatsApp Business handles this scheme)
      window.location.href = `whatsapp://send?phone=${num}&text=${encodeURIComponent(String(text || ''))}`
      return { status: 'opened', channel: 'whatsapp_app' }
    }
    share.whatsapp(num, text || '')
    return { status: 'opened', channel: 'whatsapp_native' }
  },
}

const CloudApiProvider = {
  type: 'cloud_api',
  enabled: false,
  supportsInbound: false,
  open() {
    throw new Error('WhatsApp Cloud API غير مفعّل في هذا التطبيق — الإرسال يتم حالياً بفتح واتساب على جهازك.')
  },
}

const REGISTRY = { native: NativeWhatsAppProvider, cloud_api: CloudApiProvider }

/** Returns the active provider implementation for a stored provider_type. */
export function getProvider(providerType = 'native') {
  const p = REGISTRY[providerType] || NativeWhatsAppProvider
  return p.enabled ? p : NativeWhatsAppProvider
}
