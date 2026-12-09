import 'server-only'
import { env } from '../env'

// MSG91 senders, ported from the reference app's lib/whatsapp.js and lib/sms.js.
// Numbers are stored as +91XXXXXXXXXX; MSG91 wants them without the '+'.

const toMsg91 = (mobile: string) => mobile.replace(/^\+/, '')
type Result = { ok: true; providerId?: string } | { ok: false; error: string }

export async function sendWhatsappOtp(to: string, code: string): Promise<Result> {
  return postJson('https://api.msg91.com/api/v5/whatsapp/whatsapp-outbound-message/bulk/', {
    integrated_number: env.MSG91_WHATSAPP_NUMBER,
    content_type: 'template',
    payload: {
      messaging_product: 'whatsapp',
      type: 'template',
      template: {
        name: env.MSG91_WA_OTP_TEMPLATE,
        language: { code: env.MSG91_WA_LANGUAGE, policy: 'deterministic' },
        to_and_components: [{ to: [toMsg91(to)], components: { body_1: { type: 'text', value: code }, button_1: { subtype: 'url', type: 'text', value: code } } }],
      },
    },
  })
}

export async function sendSmsOtp(to: string, code: string): Promise<Result> {
  return postJson('https://control.msg91.com/api/v5/flow', {
    template_id: env.MSG91_SMS_TEMPLATE_ID,
    short_url: '0',
    recipients: [{ mobiles: toMsg91(to), [env.MSG91_SMS_OTP_VAR]: code }],
  })
}

/**
 * Bill PDF as a WhatsApp document message. NOT ENABLED YET: the exact MSG91 payload for a
 * template with a document header must be checked against MSG91's docs and a Meta-approved
 * template before turning this on (plans/10 "WhatsApp: sending the bill automatically").
 */
export async function sendWhatsappDocument(_to: string, _template: string, _payload: Record<string, unknown>): Promise<Result> {
  return { ok: false, error: 'WhatsApp document sending is not switched on yet (see plans/10)' }
}

async function postJson(url: string, body: unknown): Promise<Result> {
  if (!env.MSG91_AUTH_KEY) return { ok: false, error: 'MSG91 is not configured' }
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', authkey: env.MSG91_AUTH_KEY },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(10000),
    })
    const data = await res.json().catch(() => ({} as any))
    if (!res.ok || data.hasError || data.status === 'fail' || data.type === 'error') {
      const err = data.errors || data.message || `HTTP ${res.status}`
      return { ok: false, error: typeof err === 'string' ? err : JSON.stringify(err) }
    }
    return { ok: true, providerId: data.request_id ?? data.data?.request_id }
  } catch (e: any) {
    return { ok: false, error: e?.message ?? 'Network error' }
  }
}
