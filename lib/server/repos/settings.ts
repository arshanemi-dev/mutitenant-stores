import 'server-only'
import { z } from 'zod'
import { ApiError } from '../api'
import { isUniqueViolation, type Db, type Queryable } from '../db'
import { audit } from '../security/limits'
import { issueOtp, verifyOtp } from '../auth/otp'
import type { StoreRow } from './stores'
import { themeSchema } from '@/lib/shared/theme'
import { billSettingsSchema, checkoutSettingsSchema, profileSchema } from '@/lib/shared/schemas'

// Store settings (plans/07-admin-panel.md "Settings") and seller managers (plans/10 "Seller managers").

export const settingsPatchSchema = z.discriminatedUnion('section', [
  z.object({ section: z.literal('profile'), data: profileSchema.extend({ storeName: z.string().trim().min(2).max(80) }) }),
  z.object({ section: z.literal('theme'), data: themeSchema }),
  z.object({ section: z.literal('bill'), data: billSettingsSchema }),
  z.object({ section: z.literal('checkout'), data: checkoutSettingsSchema }),
])
export type SettingsPatch = z.infer<typeof settingsPatchSchema>

const COLUMN = { profile: 'profile', theme: 'theme', bill: 'bill_settings', checkout: 'checkout_settings' } as const

export async function saveSettings(db: Db, store: StoreRow, patch: SettingsPatch, actorId: string, actorType: 'admin' | 'master' = 'admin') {
  await db.tx(async (q) => {
    const col = COLUMN[patch.section]
    let data: Record<string, unknown> = patch.data
    if (patch.section === 'profile') {
      const { storeName, ...profile } = patch.data
      await q.query('update stores set name = $2 where id = $1', [store.id, storeName])
      // Keep the logo and hero photo: they are saved by their uploads, not by this form.
      const [row] = await q.query<{ profile: any }>('select profile from store_settings where store_id = $1', [store.id])
      const keep = Object.fromEntries(['logoUrl', 'heroImageUrl', 'heroImageSmallUrl'].filter((k) => row?.profile?.[k]).map((k) => [k, row.profile[k]]))
      data = { ...profile, ...keep }
    }
    await q.query(
      `insert into store_settings (store_id, ${col}) values ($1, $2::jsonb)
       on conflict (store_id) do update set ${col} = excluded.${col}`, [store.id, JSON.stringify(data)])
    await audit(q, { actorType, actorId, storeId: store.id, action: `settings.${patch.section}`, after: data })
  })
}

// ── Seller managers ───────────────────────────────────────────────────────────
export type Manager = { id: string; name: string; mobile: string; is_active: boolean; verified_at: Date | null; last_sent_at: Date | null; created_at: Date }

export const listManagers = (q: Queryable, storeId: string) =>
  q.query<Manager>('select id, name, mobile, is_active, verified_at, last_sent_at, created_at from seller_managers where store_id = $1 order by created_at', [storeId])

const MAX_MANAGERS = 10

export async function addManager(db: Db, store: StoreRow, input: { name: string; mobile: string }, ip: string, actorId: string) {
  const [{ n }] = await db.query<{ n: number }>('select count(*)::int as n from seller_managers where store_id = $1', [store.id])
  if (n >= MAX_MANAGERS) throw new ApiError(409, `You can add up to ${MAX_MANAGERS} seller managers`)
  let id: string
  try {
    const [m] = await db.query<{ id: string }>('insert into seller_managers (store_id, name, mobile) values ($1, $2, $3) returning id', [store.id, input.name, input.mobile])
    id = m.id
  } catch (e) {
    if (isUniqueViolation(e)) throw new ApiError(409, 'This number is already added', 'duplicate', { mobile: 'Already added' })
    throw e
  }
  await audit(db, { actorType: 'admin', actorId, storeId: store.id, action: 'manager.add', targetType: 'manager', targetId: id, after: { name: input.name } })
  const otp = await sendManagerCode(db, store, id, ip)
  return { id, ...otp }
}

export async function sendManagerCode(db: Db, store: StoreRow, id: string, ip: string) {
  const [m] = await db.query<{ mobile: string; verified_at: Date | null }>('select mobile, verified_at from seller_managers where store_id = $1 and id = $2', [store.id, id])
  if (!m) throw new ApiError(404, 'Manager not found')
  if (m.verified_at) throw new ApiError(409, 'This number is already verified')
  return issueOtp(db, { purpose: 'verify_manager', channel: 'whatsapp', identifier: m.mobile, ip, storeId: store.id, subjectId: id })
}

/** The code reaches the manager's WhatsApp; entering it proves the number is real and agrees to get bills. */
export async function verifyManager(db: Db, store: StoreRow, id: string, challengeId: string, code: string, actorId: string) {
  const [m] = await db.query<{ mobile: string }>('select mobile from seller_managers where store_id = $1 and id = $2', [store.id, id])
  if (!m) throw new ApiError(404, 'Manager not found')
  const ok = await verifyOtp(db, { challengeId, code, purpose: 'verify_manager', identifier: m.mobile })
  if (ok.subjectId !== id || ok.storeId !== store.id) throw new ApiError(400, 'This code is for another number')
  await db.query('update seller_managers set verified_at = now(), consent_at = now() where store_id = $1 and id = $2', [store.id, id])
  await audit(db, { actorType: 'admin', actorId, storeId: store.id, action: 'manager.verify', targetType: 'manager', targetId: id })
}

export async function setManagerActive(db: Db, storeId: string, id: string, active: boolean, actorId: string) {
  const rows = await db.query('update seller_managers set is_active = $3 where store_id = $1 and id = $2 returning id', [storeId, id, active])
  if (!rows.length) throw new ApiError(404, 'Manager not found')
  await audit(db, { actorType: 'admin', actorId, storeId, action: active ? 'manager.on' : 'manager.off', targetType: 'manager', targetId: id })
}

export async function removeManager(db: Db, storeId: string, id: string, actorId: string) {
  const rows = await db.query('delete from seller_managers where store_id = $1 and id = $2 returning id', [storeId, id])
  if (!rows.length) throw new ApiError(404, 'Manager not found')
  await audit(db, { actorType: 'admin', actorId, storeId, action: 'manager.remove', targetType: 'manager', targetId: id })
}
