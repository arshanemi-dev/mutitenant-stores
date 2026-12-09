import 'server-only'
import { env } from '../env'
import { ApiError } from '../api'
import type { Db } from '../db'
import { hmac, otpCode, safeEqualHex, sha256 } from '../security/crypto'
import { rateLimit } from '../security/limits'
import { sendOtp, type Channel } from '../notify'

// OTP rules (plans/04-security.md#3-otp-rules): 6 digits from a CSPRNG, stored only as an HMAC,
// 5 tries counted atomically, 30 s resend wait, per-number and per-IP limits, fails closed.

export type OtpPurpose = 'panel_login' | 'invite_mobile' | 'invite_email' | 'customer_login' | 'verify_manager' | 'step_up'

const TTL_SECONDS: Record<Channel, number> = { whatsapp: 300, sms: 300, email: 600 }
export const identifierHash = (identifier: string) => sha256(`otp-id:${identifier.toLowerCase()}`)
const codeHash = (challengeId: string, code: string) => hmac(env.OTP_HMAC_SECRET, `${challengeId}:${code}`)

export async function issueOtp(db: Db, o: {
  purpose: OtpPurpose; channel: Channel; identifier: string; ip: string
  storeId?: string | null; subjectId?: string | null; boundTo?: string | null; payload?: unknown
}): Promise<{ challengeId: string; expiresInSeconds: number }> {
  const idHash = identifierHash(o.identifier)
  await rateLimit(db, `otp:cool:${o.purpose}:${idHash}`, 1, 30, 'Please wait 30 seconds before asking for a new code.')
  await rateLimit(db, `otp:hour:${idHash}`, 5, 3600, 'Too many codes sent to this number/email. Try again in an hour.')
  await rateLimit(db, `otp:day:${idHash}`, 10, 86400, 'Daily code limit reached for this number/email.')
  await rateLimit(db, `otp:ip:${o.ip}`, 20, 3600)

  const code = otpCode()
  const ttl = TTL_SECONDS[o.channel]
  const [row] = await db.query<{ id: string }>(
    `insert into otp_challenges (purpose, channel, identifier_hash, store_id, subject_id, code_hash, expires_at, bound_to, payload, ip)
     values ($1, $2, $3, $4, $5, 'pending', now() + ($6 || ' seconds')::interval, $7, $8::jsonb, $9) returning id`,
    [o.purpose, o.channel, idHash, o.storeId ?? null, o.subjectId ?? null, String(ttl), o.boundTo ?? null,
      o.payload === undefined ? null : JSON.stringify(o.payload), o.ip],
  )
  await db.query('update otp_challenges set code_hash = $2 where id = $1', [row.id, codeHash(row.id, code)])

  const sent = await sendOtp(db, o.channel, o.identifier, code, o.purpose, o.storeId)
  if (!sent.ok) {
    await db.query('update otp_challenges set consumed_at = now() where id = $1', [row.id])
    throw new ApiError(502, 'We could not send the code right now. Please try again in a minute.')
  }
  return { challengeId: row.id, expiresInSeconds: ttl }
}

export type VerifiedOtp = { id: string; purpose: string; subjectId: string | null; storeId: string | null; boundTo: string | null; payload: any }

/** Checks a code. The identifier must be the same one the code was sent to. */
export async function verifyOtp(db: Db, v: {
  challengeId: string; code: string; purpose: OtpPurpose; identifier: string; boundTo?: string | null
}): Promise<VerifiedOtp> {
  if (!/^\d{6}$/.test(v.code)) throw new ApiError(400, 'Enter the 6-digit code', 'otp_format')
  // One atomic step: count the try, and only for a live challenge.
  const [c] = await db.query<any>(
    `update otp_challenges set attempts = attempts + 1
     where id = $1 and purpose = $2 and consumed_at is null and expires_at > now() and attempts < max_attempts
     returning id, purpose, identifier_hash, subject_id, store_id, bound_to, payload, code_hash, attempts, max_attempts`,
    [v.challengeId, v.purpose],
  )
  if (!c) throw new ApiError(400, 'This code has expired or was tried too many times. Ask for a new code.', 'otp_dead')
  const matches = c.identifier_hash === identifierHash(v.identifier) && (v.boundTo ?? null) === (c.bound_to ?? null)
  if (!matches || !safeEqualHex(c.code_hash, codeHash(c.id, v.code))) {
    const left = c.max_attempts - c.attempts
    throw new ApiError(400, left > 0 ? `Wrong code. ${left} ${left === 1 ? 'try' : 'tries'} left.` : 'Wrong code. Ask for a new code.', 'otp_wrong')
  }
  const done = await db.query('update otp_challenges set consumed_at = now() where id = $1 and consumed_at is null returning id', [c.id])
  if (!done.length) throw new ApiError(400, 'This code was already used.', 'otp_dead')
  return { id: c.id, purpose: c.purpose, subjectId: c.subject_id, storeId: c.store_id, boundTo: c.bound_to, payload: c.payload }
}
