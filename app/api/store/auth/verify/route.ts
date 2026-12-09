import { cookies } from 'next/headers'
import { z } from 'zod'
import { ApiError, body, clientIp, route } from '@/lib/server/api'
import { getDb } from '@/lib/server/db'
import { verifyOtp } from '@/lib/server/auth/otp'
import { createSession, LOGIN_NONCE_COOKIE } from '@/lib/server/auth/sessions'
import { sha256 } from '@/lib/server/security/crypto'
import { apiStorefront } from '@/lib/server/storefront'
import { findOrCreateCustomer, parseIdentifier } from '@/lib/server/repos/customers'

export const POST = route(async (req) => {
  const { store } = await apiStorefront()
  const input = await body(req, z.object({ identifier: z.string().trim().max(120), challengeId: z.uuid(), code: z.string().trim() }))
  const id = parseIdentifier(input.identifier)
  if (!id) throw new ApiError(400, 'Please start again')
  const jar = await cookies()
  const nonce = jar.get(LOGIN_NONCE_COOKIE)?.value
  if (!nonce) throw new ApiError(400, 'This code has expired. Ask for a new one.', 'otp_dead')
  const db = await getDb()
  const ok = await verifyOtp(db, { challengeId: input.challengeId, code: input.code, purpose: 'customer_login', identifier: id.mobile ?? id.email!, boundTo: sha256(nonce) })
  if (ok.storeId !== store.id) throw new ApiError(400, 'This code is for another store')
  const customer = await findOrCreateCustomer(db, store.id, id)
  if (customer.status === 'blocked') throw new ApiError(403, 'This account can’t order from this store. Please contact the store.')
  jar.delete(LOGIN_NONCE_COOKIE)
  await createSession(db, 'customer', customer.id, { storeId: store.id, ip: clientIp(req), userAgent: req.headers.get('user-agent') ?? undefined })
  return { ok: true, isNew: !customer.name }
})
