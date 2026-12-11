import 'server-only'
import { env, isDev } from '../env'
import type { Db, Queryable } from '../db'
import { decrypt, encrypt } from '../security/crypto'
import { maskEmail, maskMobile } from '@/lib/shared/text'
import { isDemoMobile } from '@/lib/shared/demo'
import { sendSmsOtp, sendWhatsappDocument, sendWhatsappOtp } from './msg91'
import { emailConfigured, sendEmail } from './email'

// Messages go through `notification_outbox` with retries (plans/10 "Message outbox").
// When no provider is set up in development, messages go to the "dev inbox" (/dev/outbox)
// so OTPs and bill messages can be read locally. In production that is an error.

export type Channel = 'whatsapp' | 'sms' | 'email'
export type Template = 'otp' | 'invite' | 'new_order_bill' | 'order_bill_customer' | 'plan_reminder' | 'manager_verify'
  | 'quote_new' | 'quote_updated' | 'order_confirmed' | 'quote_to_buyer'

const RETRY_MINUTES = [1, 5, 15, 60]
const mask = (channel: Channel, to: string) => (channel === 'email' ? maskEmail(to) : maskMobile(to))

export async function queueMessage(
  q: Queryable,
  m: { storeId?: string | null; channel: Channel; to: string; template: Template; payload: Record<string, unknown>; idempotencyKey: string },
): Promise<string | null> {
  const rows = await q.query<{ id: string }>(
    `insert into notification_outbox (store_id, channel, to_masked, to_enc, template, payload, idempotency_key)
     values ($1, $2, $3, $4, $5, $6::jsonb, $7) on conflict (idempotency_key) do nothing returning id`,
    [m.storeId ?? null, m.channel, mask(m.channel, m.to), encrypt(m.to), m.template, JSON.stringify(m.payload), m.idempotencyKey],
  )
  return rows[0]?.id ?? null
}

type Result = { ok: true; providerId?: string } | { ok: false; error: string }

function devInbox(channel: Channel, to: string, template: Template, payload: Record<string, any>): Result {
  console.info(`[dev-inbox] ${channel} → ${mask(channel, to)} · ${template} ${JSON.stringify(payload)}`)
  return { ok: true, providerId: 'dev-inbox' }
}

async function send(channel: Channel, to: string, template: Template, payload: Record<string, any>): Promise<Result> {
  // Demo accounts have made-up numbers: never send them real messages (lib/shared/demo.ts).
  if (isDev && channel !== 'email' && isDemoMobile(to)) return devInbox(channel, to, template, payload)
  if (channel === 'email' && emailConfigured()) return sendEmail(to, template, payload)
  if (template === 'otp' && (channel === 'whatsapp' || channel === 'sms')) {
    // WhatsApp first; if it is not set up or fails, the same code goes by SMS.
    if (channel === 'whatsapp' && env.MSG91_WA_OTP_TEMPLATE) {
      const r = await sendWhatsappOtp(to, String(payload.code))
      if (r.ok || !env.MSG91_SMS_TEMPLATE_ID) return r
    }
    if (env.MSG91_SMS_TEMPLATE_ID) return sendSmsOtp(to, String(payload.code))
  }
  if ((template === 'new_order_bill' || template === 'order_bill_customer') && channel === 'whatsapp' && process.env.MSG91_WA_BILL_TEMPLATE) {
    return sendWhatsappDocument(to, template, payload)
  }
  if (isDev) return devInbox(channel, to, template, payload)
  return { ok: false, error: `${channel} sending for "${template}" is not set up` }
}

/** Send one queued message now (used right after queueing and by the retry cron). */
export async function deliver(db: Db, id: string): Promise<boolean> {
  const [m] = await db.query<any>(
    `update notification_outbox set status = 'sending', attempts = attempts + 1
     where id = $1 and status in ('queued', 'failed') and next_attempt_at <= now() returning *`,
    [id],
  )
  if (!m) return false
  const res = await send(m.channel, decrypt(m.to_enc), m.template, m.payload).catch((e) => ({ ok: false as const, error: String(e?.message ?? e) }))
  if (res.ok) {
    await db.query(`update notification_outbox set status = 'sent', sent_at = now(), provider_message_id = $2, last_error = null where id = $1`, [id, res.providerId ?? null])
    return true
  }
  const wait = RETRY_MINUTES[m.attempts - 1]
  await db.query(
    `update notification_outbox set status = $2, last_error = $3, next_attempt_at = now() + ($4 || ' minutes')::interval where id = $1`,
    [id, wait ? 'failed' : 'dead', res.error.slice(0, 500), String(wait ?? 0)],
  )
  return false
}

export async function deliverDue(db: Db, limit = 25): Promise<number> {
  const due = await db.query<{ id: string }>(
    `select id from notification_outbox where status in ('queued', 'failed') and next_attempt_at <= now() order by next_attempt_at limit $1`, [limit])
  let sent = 0
  for (const { id } of due) if (await deliver(db, id)) sent++
  return sent
}

/**
 * OTPs are sent directly (not retried — the user can press "Resend"). The code is never stored
 * in the outbox in production; in development it is kept so the dev inbox can show it.
 */
export async function sendOtp(db: Db, channel: Channel, to: string, code: string, purpose: string, storeId?: string | null): Promise<Result> {
  const res = await send(channel, to, 'otp', { code, purpose })
  await db.query(
    `insert into notification_outbox (store_id, channel, to_masked, to_enc, template, payload, idempotency_key, status, attempts, sent_at, last_error)
     values ($1, $2, $3, $4, 'otp', $5::jsonb, $6, $7, 1, case when $7 = 'sent' then now() end, $8)`,
    [storeId ?? null, channel, mask(channel, to), encrypt(to), JSON.stringify({ purpose, code: isDev ? code : '••••••' }),
      `otp:${crypto.randomUUID()}`, res.ok ? 'sent' : 'dead', res.ok ? null : res.error],
  )
  return res
}
