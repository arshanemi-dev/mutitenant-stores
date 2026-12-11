import 'server-only'
import { env } from '../env'
import { hmac, safeEqualHex } from '../security/crypto'

// Bill share links: /bill/{invoiceId}.{sig}. Nothing secret is stored; rotating the invoice's
// share_salt (or setting share_revoked_at) kills every old link (plans/10 "Share link").

const sig = (invoiceId: string, salt: string) => hmac(env.SESSION_SECRET, `bill-share:${invoiceId}:${salt}`).slice(0, 32)

export const billShareToken = (invoiceId: string, salt: string) => `${invoiceId}.${sig(invoiceId, salt)}`

export function parseShareToken(token: string): { invoiceId: string; sig: string } | null {
  const m = /^([0-9a-f-]{36})\.([0-9a-f]{32})$/.exec(token)
  return m ? { invoiceId: m[1], sig: m[2] } : null
}

export const checkShareSig = (invoiceId: string, salt: string, given: string) => safeEqualHex(sig(invoiceId, salt), given)

// Quotation links: /q/{orderId}.{sig}. Anyone with the link sees the open order read-only.
const quoteSig = (orderId: string, salt: string) => hmac(env.SESSION_SECRET, `quote-share:${orderId}:${salt}`).slice(0, 32)
export const quoteShareToken = (orderId: string, salt: string) => `${orderId}.${quoteSig(orderId, salt)}`
export const checkQuoteSig = (orderId: string, salt: string, given: string) => safeEqualHex(quoteSig(orderId, salt), given)
