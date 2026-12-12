import 'server-only'
import { cookies } from 'next/headers'
import { z } from 'zod'
import { ApiError } from '../api'
import type { Db } from '../db'
import { randomToken, sha256 } from '../security/crypto'
import { rateLimit } from '../security/limits'
import { issueOtp, verifyOtp } from './otp'
import { cookieBase, createSession, DEVICE_COOKIE, LOGIN_NONCE_COOKIE } from './sessions'
import { checkPassword, findPanelUser, noteLoginFailure, noteLoginSuccess } from '../repos/users'
import { maskEmail, maskMobile, normalizeMobile } from '@/lib/shared/text'

// Panel login (plans/04-security.md §1): password, then an OTP for the master admin always and for
// an admin on a new device. The OTP is tied to this browser by a one-time nonce cookie, so a code
// sent for one login attempt can't finish another one.

export const loginSchema = z.object({ identifier: z.string().trim().min(3).max(120), password: z.string().min(1).max(200) })
export const loginOtpSchema = z.object({ challengeId: z.uuid(), code: z.string().trim() })

// Compared when the account doesn't exist, so a wrong email takes as long as a wrong password.
const DUMMY_HASH = '$2b$12$fmGZpIBYQ71j/vxHyXMiT..Lde4MX3JSy1baB/HdoboDT1AMoeNf2'
const homeFor = (role: string) => (role === 'master_admin' ? '/master' : '/admin')

type Ctx = { ip: string; userAgent?: string; /** set when logging in on a store's own address */ storeHost?: string | null }

/** On a store's own address only that store's admin may log in. Returns where to go after login. */
async function storeHostHome(user: { id: string; role: string }, storeHost: string | null | undefined): Promise<string> {
  if (!storeHost) return homeFor(user.role)
  const { resolveStoreByHost } = await import('../repos/stores')
  const store = await resolveStoreByHost(storeHost)
  // Same answer as a wrong password: no hint which accounts exist or own which store.
  if (!store || user.role !== 'admin' || store.admin_id !== user.id) throw new ApiError(401, 'Wrong email/mobile or password')
  return `/admin/${store.slug}`
}

export async function startPanelLogin(db: Db, input: z.infer<typeof loginSchema>, ctx: Ctx) {
  const ident = normalizeMobile(input.identifier) ?? input.identifier.toLowerCase()
  await rateLimit(db, `login:ip:${ctx.ip}`, 30, 900, 'Too many login tries from this network. Wait 15 minutes.')
  await rateLimit(db, `login:id:${sha256(ident)}`, 10, 900, 'Too many login tries for this account. Wait 15 minutes.')
  const user = await findPanelUser(db, ident)
  const ok = await checkPassword(input.password, user?.password_hash ?? DUMMY_HASH)
  if (!user || !user.password_hash) throw new ApiError(401, 'Wrong email/mobile or password')
  if (user.locked_until && new Date(user.locked_until) > new Date()) throw new ApiError(423, 'Too many wrong passwords. Try again in 15 minutes.')
  if (!ok) {
    await noteLoginFailure(db, user.id)
    throw new ApiError(401, 'Wrong email/mobile or password')
  }
  const home = await storeHostHome(user, ctx.storeHost)
  if (user.status === 'invited') throw new ApiError(403, 'Please finish your invite first. Open the link we sent on WhatsApp/email.')
  if (user.status !== 'active') throw new ApiError(403, 'This account is paused. Please contact the platform team.')

  const jar = await cookies()
  const device = jar.get(DEVICE_COOKIE)?.value
  const [known] = device ? await db.query('select 1 from known_devices where user_id = $1 and device_hash = $2', [user.id, sha256(device)]) : []
  if (user.role === 'master_admin' || !known) {
    const nonce = randomToken(24)
    jar.set(LOGIN_NONCE_COOKIE, nonce, { ...cookieBase, maxAge: 600 })
    const channel = user.mobile ? 'whatsapp' : 'email'
    const to = user.mobile ?? user.email
    const { challengeId } = await issueOtp(db, { purpose: 'panel_login', channel, identifier: to, ip: ctx.ip, subjectId: user.id, boundTo: sha256(nonce) })
    return { step: 'otp' as const, challengeId, channel, sentTo: channel === 'email' ? maskEmail(to) : maskMobile(to), reason: user.role === 'master_admin' ? 'master' : 'new_device' }
  }
  await finishLogin(db, user.id, user.role, ctx)
  return { step: 'done' as const, redirect: home }
}

export async function verifyPanelLogin(db: Db, input: z.infer<typeof loginOtpSchema>, ctx: Ctx) {
  const jar = await cookies()
  const nonce = jar.get(LOGIN_NONCE_COOKIE)?.value
  if (!nonce) throw new ApiError(400, 'This login took too long. Please enter your password again.', 'otp_dead')
  const [c] = await db.query<{ subject_id: string }>(`select subject_id from otp_challenges where id = $1 and purpose = 'panel_login'`, [input.challengeId])
  const [user] = c ? await db.query<{ id: string; role: string; mobile: string | null; email: string; status: string }>(
    'select id, role, mobile, email, status from platform_users where id = $1', [c.subject_id]) : []
  if (!user) throw new ApiError(400, 'This code has expired. Please log in again.', 'otp_dead')
  await verifyOtp(db, { challengeId: input.challengeId, code: input.code, purpose: 'panel_login', identifier: user.mobile ?? user.email, boundTo: sha256(nonce) })
  if (user.status !== 'active') throw new ApiError(403, 'This account is paused.')
  const home = await storeHostHome(user, ctx.storeHost)
  jar.delete(LOGIN_NONCE_COOKIE)
  // Remember this browser for admins (the master is asked every time).
  let device = jar.get(DEVICE_COOKIE)?.value
  if (!device) {
    device = randomToken(24)
    jar.set(DEVICE_COOKIE, device, { ...cookieBase, maxAge: 400 * 86400 })
  }
  await db.query(
    `insert into known_devices (user_id, device_hash) values ($1, $2) on conflict (user_id, device_hash) do update set last_seen_at = now()`, [user.id, sha256(device)])
  await finishLogin(db, user.id, user.role, ctx)
  return { redirect: home }
}

async function finishLogin(db: Db, userId: string, role: string, ctx: Ctx) {
  await createSession(db, role === 'master_admin' ? 'master' : 'admin', userId, { ip: ctx.ip, userAgent: ctx.userAgent })
  await noteLoginSuccess(db, userId)
}
