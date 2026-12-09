import { cookies } from 'next/headers'
import { z } from 'zod'
import { ApiError, body, clientIp, route } from '@/lib/server/api'
import { getDb } from '@/lib/server/db'
import { issueOtp } from '@/lib/server/auth/otp'
import { cookieBase, LOGIN_NONCE_COOKIE } from '@/lib/server/auth/sessions'
import { randomToken, sha256 } from '@/lib/server/security/crypto'
import { rateLimit } from '@/lib/server/security/limits'
import { apiStorefront } from '@/lib/server/storefront'
import { parseIdentifier } from '@/lib/server/repos/customers'
import { maskEmail, maskMobile } from '@/lib/shared/text'

// Customer login: mobile (WhatsApp code) or email. No signup — a new number makes an account on verify.
export const POST = route(async (req) => {
  const { store } = await apiStorefront()
  const { identifier } = await body(req, z.object({ identifier: z.string().trim().min(5).max(120) }))
  const id = parseIdentifier(identifier)
  if (!id) throw new ApiError(400, 'Enter a 10-digit mobile number or an email', 'identifier', { identifier: 'Enter a 10-digit mobile number or an email' })
  const db = await getDb()
  await rateLimit(db, `store-otp:${store.id}:${clientIp(req)}`, 15, 3600, 'Too many codes asked from this network. Try again later.')
  const nonce = randomToken(24)
  ;(await cookies()).set(LOGIN_NONCE_COOKIE, nonce, { ...cookieBase, maxAge: 900 })
  const to = id.mobile ?? id.email!
  const r = await issueOtp(db, { purpose: 'customer_login', channel: id.mobile ? 'whatsapp' : 'email', identifier: to, ip: clientIp(req), storeId: store.id, boundTo: sha256(nonce) })
  return { challengeId: r.challengeId, identifier: to, sentTo: id.mobile ? maskMobile(to) : maskEmail(to), channel: id.mobile ? 'whatsapp' : 'email' }
})
