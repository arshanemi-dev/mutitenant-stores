import 'server-only'
import { cookies } from 'next/headers'
import { isDev } from '../env'
import type { Db } from '../db'
import { randomToken, sha256 } from '../security/crypto'

// Random session IDs in httpOnly cookies; the DB keeps only the SHA-256 hash, so every
// session can be ended at once (plans/04-security.md §1). Host-only cookies: panel cookies
// live on the app host, customer cookies on each store host. No tokens in localStorage.

export type SessionKind = 'master' | 'admin' | 'customer'
const PANEL = isDev ? 'mts_ps' : '__Host-ps'
const CUSTOMER = isDev ? 'mts_cs' : '__Host-cs'
export const DEVICE_COOKIE = isDev ? 'mts_dev' : '__Host-dev'
export const LOGIN_NONCE_COOKIE = isDev ? 'mts_login' : '__Host-login'

const LIFETIME: Record<SessionKind, { idle: number; absolute: number }> = {
  master: { idle: 30 * 60, absolute: 12 * 3600 },
  admin: { idle: 24 * 3600, absolute: 30 * 86400 },
  customer: { idle: 90 * 86400, absolute: 365 * 86400 },
}

const cookieName = (kind: SessionKind) => (kind === 'customer' ? CUSTOMER : PANEL)

export const cookieBase = { httpOnly: true, secure: !isDev, sameSite: 'lax' as const, path: '/' }

export async function createSession(db: Db, kind: SessionKind, subjectId: string, ctx: { storeId?: string; ip?: string; userAgent?: string }) {
  const token = randomToken(32)
  const life = LIFETIME[kind]
  await db.query(
    `insert into sessions (id_hash, subject_type, subject_id, store_id, idle_expires_at, absolute_expires_at, ip, user_agent)
     values ($1, $2, $3, $4, now() + ($5 || ' seconds')::interval, now() + ($6 || ' seconds')::interval, $7, $8)`,
    [sha256(token), kind === 'customer' ? 'customer' : 'platform_user', subjectId, ctx.storeId ?? null,
      String(life.idle), String(life.absolute), ctx.ip ?? null, ctx.userAgent?.slice(0, 300) ?? null],
  )
  const jar = await cookies()
  jar.set(cookieName(kind), token, { ...cookieBase, maxAge: life.absolute })
}

export type SessionRow = { id_hash: string; subject_id: string; store_id: string | null; step_up_at: Date | null; last_seen_at: Date }

export async function readSession(db: Db, kind: SessionKind, storeId?: string): Promise<SessionRow | null> {
  const token = (await cookies()).get(cookieName(kind))?.value
  if (!token || token.length < 30) return null
  const [s] = await db.query<SessionRow>(
    `select id_hash, subject_id, store_id, step_up_at, last_seen_at from sessions
     where id_hash = $1 and subject_type = $2 and revoked_at is null and idle_expires_at > now() and absolute_expires_at > now()`,
    [sha256(token), kind === 'customer' ? 'customer' : 'platform_user'],
  )
  if (!s) return null
  if (kind === 'customer' && s.store_id !== storeId) return null // a cookie from one store never works on another
  if (Date.now() - new Date(s.last_seen_at).getTime() > 60 * 1000) {
    // Master sessions (12 h max) slide by 30 min, admin by 24 h, customers by 90 days.
    await db.query(
      `update sessions set last_seen_at = now(), idle_expires_at = least(absolute_expires_at, now() + case
         when subject_type = 'customer' then ($2 || ' seconds')::interval
         when absolute_expires_at - created_at <= interval '12 hours' then ($3 || ' seconds')::interval
         else ($4 || ' seconds')::interval end) where id_hash = $1`,
      [s.id_hash, String(LIFETIME.customer.idle), String(LIFETIME.master.idle), String(LIFETIME.admin.idle)],
    )
  }
  return s
}

export async function endSession(db: Db, kind: SessionKind) {
  const jar = await cookies()
  const token = jar.get(cookieName(kind))?.value
  if (token) await db.query(`update sessions set revoked_at = now(), revoke_reason = 'logout' where id_hash = $1`, [sha256(token)])
  jar.delete(cookieName(kind))
}

export async function endAllSessions(db: Db, subjectType: 'platform_user' | 'customer', subjectId: string, reason: string) {
  await db.query(`update sessions set revoked_at = now(), revoke_reason = $3 where subject_type = $1 and subject_id = $2 and revoked_at is null`,
    [subjectType, subjectId, reason])
}

export async function markStepUp(db: Db, sessionHash: string) {
  await db.query('update sessions set step_up_at = now() where id_hash = $1', [sessionHash])
}
