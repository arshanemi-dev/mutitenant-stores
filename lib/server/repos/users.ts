import 'server-only'
import bcrypt from 'bcryptjs'
import { z } from 'zod'
import { ApiError } from '../api'
import { appUrl } from '../env'
import { isUniqueViolation, type Db, type Queryable } from '../db'
import { randomToken, sha256 } from '../security/crypto'
import { audit } from '../security/limits'
import { queueMessage } from '../notify'
import type { Address, adminCreateSchema, companySchema } from '@/lib/shared/schemas'
import { syncStoreStatus } from './subscriptions'

export const hashPassword = (p: string) => bcrypt.hash(p, 12)
export const checkPassword = (p: string, hash: string | null) => (hash ? bcrypt.compare(p, hash) : Promise.resolve(false))

export const passwordSchema = z.string().min(10, 'Use at least 10 characters').max(72)
  .refine((p) => /[a-zA-Z]/.test(p) && /\d/.test(p), 'Use letters and numbers')
  .refine((p) => !['password123', '1234567890', 'qwerty1234'].includes(p.toLowerCase()), 'This password is too common')

export type PanelUserRow = {
  id: string; role: 'master_admin' | 'admin'; name: string; email: string; mobile: string | null; password_hash: string | null
  status: string; failed_logins: number; locked_until: Date | null; email_verified_at: Date | null; mobile_verified_at: Date | null
}

export async function findPanelUser(q: Queryable, identifier: string): Promise<PanelUserRow | null> {
  const [u] = await q.query<PanelUserRow>(
    `select * from platform_users where lower(email) = lower($1) or mobile = $1 limit 1`, [identifier])
  return u ?? null
}

export async function noteLoginFailure(q: Queryable, userId: string) {
  await q.query(
    `update platform_users set failed_logins = failed_logins + 1,
       locked_until = case when failed_logins + 1 >= 5 then now() + interval '15 minutes' else locked_until end
     where id = $1`, [userId])
}

export async function noteLoginSuccess(q: Queryable, userId: string) {
  await q.query('update platform_users set failed_logins = 0, locked_until = null, last_login_at = now() where id = $1', [userId])
}

// ── Admins (created only by the master admin) ──────────────────────────────────
type AdminInput = z.infer<typeof adminCreateSchema>

export async function createAdmin(db: Db, input: AdminInput, actorId: string) {
  const token = randomToken(32)
  try {
    const user = await db.tx(async (q) => {
      const [u] = await q.query<{ id: string }>(
        `insert into platform_users (role, name, email, mobile, status, created_by) values ('admin', $1, $2, $3, 'invited', $4) returning id`,
        [input.name, input.email, input.mobile, actorId])
      await q.query(
        `insert into admin_profiles (user_id, company_name, gstin, pan, address1, address2, city, state_code, pincode)
         values ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
        [u.id, input.companyName, input.gstin ?? null, input.pan ?? null, input.address1, input.address2 ?? null, input.city, input.stateCode, input.pincode])
      await q.query(`insert into invites (user_id, token_hash, expires_at) values ($1, $2, now() + interval '72 hours')`, [u.id, sha256(token)])
      await audit(q, { actorType: 'master', actorId, action: 'admin.create', targetType: 'admin', targetId: u.id, after: { ...input } })
      return u
    })
    const inviteUrl = await sendInvite(db, user.id, input.mobile, input.email, token, input.companyName)
    return { id: user.id, inviteUrl }
  } catch (e) {
    if (isUniqueViolation(e)) throw new ApiError(409, 'An account with this email or mobile already exists', 'duplicate', { email: 'Already used', mobile: 'Already used' })
    throw e
  }
}

async function sendInvite(db: Db, userId: string, mobile: string, email: string, token: string, company: string) {
  const link = appUrl(`/invite/${token}`)
  const payload = { link, company }
  const key = `invite:${userId}:${sha256(token).slice(0, 12)}`
  for (const [channel, to] of [['whatsapp', mobile], ['email', email]] as const) {
    const id = await queueMessage(db, { channel, to, template: 'invite', payload, idempotencyKey: `${key}:${channel}` })
    if (id) {
      const { deliver } = await import('../notify')
      await deliver(db, id).catch(() => {})
    }
  }
  // The master can also copy this link and send it by hand.
  return link
}

export async function resendInvite(db: Db, userId: string, actorId: string) {
  const [u] = await db.query<any>(`select u.id, u.mobile, u.email, u.status, p.company_name from platform_users u join admin_profiles p on p.user_id = u.id where u.id = $1 and u.role = 'admin'`, [userId])
  if (!u) throw new ApiError(404, 'Admin not found')
  if (u.status !== 'invited') throw new ApiError(409, 'This admin has already accepted the invite')
  const token = randomToken(32)
  await db.query(`update invites set used_at = now() where user_id = $1 and used_at is null`, [userId])
  await db.query(`insert into invites (user_id, token_hash, expires_at) values ($1, $2, now() + interval '72 hours')`, [userId, sha256(token)])
  await audit(db, { actorType: 'master', actorId, action: 'admin.invite_resend', targetType: 'admin', targetId: userId })
  return { inviteUrl: await sendInvite(db, userId, u.mobile, u.email, token, u.company_name) }
}

export async function getInvite(q: Queryable, token: string) {
  const [i] = await q.query<any>(
    `select i.id as invite_id, u.id, u.name, u.email, u.mobile, u.email_verified_at, u.mobile_verified_at, p.company_name
     from invites i join platform_users u on u.id = i.user_id join admin_profiles p on p.user_id = u.id
     where i.token_hash = $1 and i.used_at is null and i.expires_at > now() and u.status = 'invited'`, [sha256(token)])
  return i ?? null
}

export async function completeInvite(db: Db, token: string, password: string) {
  return db.tx(async (q) => {
    const invite = await getInvite(q, token)
    if (!invite) throw new ApiError(404, 'This invite link has expired. Ask the platform to send a new one.')
    if (!invite.email_verified_at || !invite.mobile_verified_at) throw new ApiError(400, 'Verify your mobile and email first')
    await q.query(`update platform_users set password_hash = $2, status = 'active' where id = $1`, [invite.id, await hashPassword(password)])
    await q.query('update invites set used_at = now() where id = $1', [invite.invite_id])
    for (const s of await q.query<{ id: string }>('select id from stores where admin_id = $1', [invite.id])) await syncStoreStatus(q, s.id)
    await audit(q, { actorType: 'admin', actorId: invite.id, action: 'admin.invite_accepted', targetType: 'admin', targetId: invite.id })
    return invite.id as string
  })
}

export async function listAdmins(q: Queryable) {
  return q.query<any>(
    `select u.id, u.name, u.email, u.mobile, u.status, u.email_verified_at, u.mobile_verified_at, u.created_at, u.last_login_at,
       p.company_name, p.gstin, p.city, p.state_code, p.max_stores,
       (select count(*)::int from stores s where s.admin_id = u.id) as stores,
       (select count(*)::int from stores s where s.admin_id = u.id and s.status in ('grace', 'paused')) as stores_attention
     from platform_users u join admin_profiles p on p.user_id = u.id where u.role = 'admin' order by u.created_at desc`)
}

export async function getAdmin(q: Queryable, id: string) {
  const [a] = await q.query<any>(
    `select u.id, u.name, u.email, u.mobile, u.status, u.email_verified_at, u.mobile_verified_at, u.created_at, u.last_login_at, p.*
     from platform_users u join admin_profiles p on p.user_id = u.id where u.id = $1 and u.role = 'admin'`, [id])
  return a ?? null
}

export async function updateCompany(db: Db, id: string, input: z.infer<typeof companySchema> & { name: string }, actorId: string) {
  return db.tx(async (q) => {
    const before = await getAdmin(q, id)
    if (!before) throw new ApiError(404, 'Admin not found')
    await q.query(`update platform_users set name = $2 where id = $1`, [id, input.name])
    await q.query(
      `update admin_profiles set company_name = $2, gstin = $3, pan = $4, address1 = $5, address2 = $6, city = $7, state_code = $8, pincode = $9, pending_change = null
       where user_id = $1`,
      [id, input.companyName, input.gstin ?? null, input.pan ?? null, input.address1, input.address2 ?? null, input.city, input.stateCode, input.pincode])
    await audit(q, { actorType: 'master', actorId, action: 'admin.company_update', targetType: 'admin', targetId: id,
      before: { companyName: before.company_name, gstin: before.gstin, address1: before.address1, city: before.city, stateCode: before.state_code }, after: input })
  })
}

/**
 * The seller changes their own company address (Settings → Store details). Name and GSTIN stay with the
 * platform. With a GSTIN the state is fixed: its first 2 digits are the state, so moving state needs a new
 * GSTIN (ask the platform). Past bills keep the address they were made with (orders.seller_snapshot).
 */
export async function updateOwnAddress(db: Db, adminId: string, input: Address) {
  return db.tx(async (q) => {
    const [p] = await q.query<any>('select gstin, address1, address2, city, state_code, pincode from admin_profiles where user_id = $1 for update', [adminId])
    if (!p) throw new ApiError(404, 'Company not found')
    if (p.gstin && input.stateCode !== p.gstin.slice(0, 2)) {
      throw new ApiError(400, 'Your GSTIN is registered in another state. To move state, ask the platform team to update your GSTIN.', 'state_locked', { stateCode: 'Fixed by your GSTIN' })
    }
    await q.query('update admin_profiles set address1 = $2, address2 = $3, city = $4, state_code = $5, pincode = $6 where user_id = $1',
      [adminId, input.address1, input.address2 ?? null, input.city, input.stateCode, input.pincode])
    await audit(q, { actorType: 'admin', actorId: adminId, action: 'admin.address_update', targetType: 'admin', targetId: adminId,
      before: { address1: p.address1, address2: p.address2, city: p.city, stateCode: p.state_code, pincode: p.pincode }, after: input })
  })
}

/** How many stores a seller may have (null = no limit). Existing stores are never removed. */
export async function setMaxStores(db: Db, id: string, maxStores: number | null, actorId: string) {
  await db.tx(async (q) => {
    const [p] = await q.query<{ max_stores: number | null }>('update admin_profiles set max_stores = $2 where user_id = $1 returning max_stores', [id, maxStores])
    if (!p) throw new ApiError(404, 'Admin not found')
    await audit(q, { actorType: 'master', actorId, action: 'admin.max_stores', targetType: 'admin', targetId: id, after: { maxStores } })
  })
}

export async function setAdminStatus(db: Db, id: string, status: 'active' | 'paused', actorId: string) {
  await db.tx(async (q) => {
    const [u] = await q.query<{ status: string }>(`select status from platform_users where id = $1 and role = 'admin'`, [id])
    if (!u) throw new ApiError(404, 'Admin not found')
    if (u.status === 'invited') throw new ApiError(409, 'The admin has not accepted the invite yet')
    await q.query('update platform_users set status = $2 where id = $1', [id, status])
    if (status === 'paused') await q.query(`update sessions set revoked_at = now(), revoke_reason = 'paused' where subject_type = 'platform_user' and subject_id = $1 and revoked_at is null`, [id])
    for (const s of await q.query<{ id: string }>('select id from stores where admin_id = $1', [id])) await syncStoreStatus(q, s.id)
    await audit(q, { actorType: 'master', actorId, action: `admin.${status === 'paused' ? 'pause' : 'unpause'}`, targetType: 'admin', targetId: id })
  })
}
