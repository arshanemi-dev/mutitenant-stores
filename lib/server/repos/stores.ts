import 'server-only'
import { cache } from 'react'
import { redirect } from 'next/navigation'
import { appUrl, env } from '../env'
import { getDb, pgArray, type Queryable } from '../db'
import { normalizeTheme, type StoreTheme } from '@/lib/shared/theme'
import { billSettingsSchema, checkoutSettingsSchema, type BillSettings, type StoreProfile } from '@/lib/shared/schemas'
import { defaultPrefix } from '@/lib/shared/billNumber'

export type StoreStatus = 'draft' | 'active' | 'grace' | 'paused' | 'suspended'
export type StoreRow = {
  id: string; admin_id: string; name: string; slug: string; status: StoreStatus
  storage_mode: 'supabase' | 'r2' | 'own_supabase'; storage_quota_bytes: number; extra_product_slots: number
  pause_reason: string | null; created_at: Date
}

const STORE_COLS = 'id, admin_id, name, slug, status, storage_mode, storage_quota_bytes, extra_product_slots, pause_reason, created_at'

export async function getOwnedStore(adminId: string, slug: string): Promise<StoreRow | null> {
  const db = await getDb()
  const [s] = await db.query<StoreRow>(`select ${STORE_COLS} from stores where admin_id = $1 and lower(slug) = lower($2)`, [adminId, slug])
  return s ?? null
}

export async function listStoresForAdmin(adminId: string): Promise<StoreRow[]> {
  const db = await getDb()
  return db.query<StoreRow>(`select ${STORE_COLS} from stores where admin_id = $1 order by created_at`, [adminId])
}

export async function getStoreById(id: string): Promise<StoreRow | null> {
  const db = await getDb()
  const [s] = await db.query<StoreRow>(`select ${STORE_COLS} from stores where id = $1`, [id])
  return s ?? null
}

/** blousekart.com or www.blousekart.com (the platform's own bare domain). */
export const isPlatformRoot = (host: string) => {
  const platform = env.PLATFORM_DOMAIN.toLowerCase()
  const h = host.toLowerCase().trim()
  return h === platform || h === `www.${platform}`
}

/** Host → store. Sub-domains of the platform domain, or an active custom domain. */
export const resolveStoreByHost = cache(async (rawHost: string): Promise<StoreRow | null> => {
  const host = rawHost.toLowerCase().trim()
  const platform = env.PLATFORM_DOMAIN.toLowerCase()
  const suffix = `.${platform}`
  const db = await getDb()
  // The bare platform domain and its www. open the store that claimed either one (Master → Domains).
  const names = isPlatformRoot(host) ? [platform, `www.${platform}`] : [host]
  if (names.length === 1 && host.endsWith(suffix)) {
    const slug = host.slice(0, -suffix.length)
    if (!slug || slug.includes('.')) return null
    const [s] = await db.query<StoreRow>(`select ${STORE_COLS} from stores where lower(slug) = $1`, [slug])
    return s ?? null
  }
  const [s] = await db.query<StoreRow>(
    `select ${STORE_COLS.split(', ').map((c) => `s.${c}`).join(', ')} from store_domains d join stores s on s.id = d.store_id
     where lower(d.host) = any($1::text[]) and d.status = 'active' and d.kind = 'custom' order by d.is_primary desc limit 1`, [pgArray(names)])
  return s ?? null
})

export type Company = {
  companyName: string; gstin: string | null; pan: string | null; address1: string; address2: string | null
  city: string; stateCode: string; pincode: string; mobile: string | null; email: string | null; contactName: string
}

export async function getCompany(q: Queryable, adminId: string): Promise<Company | null> {
  const [c] = await q.query<any>(
    `select p.*, u.name as contact_name, u.mobile as user_mobile, u.email as user_email
     from admin_profiles p join platform_users u on u.id = p.user_id where p.user_id = $1`, [adminId])
  if (!c) return null
  return {
    companyName: c.company_name, gstin: c.gstin, pan: c.pan, address1: c.address1, address2: c.address2, city: c.city,
    stateCode: c.state_code, pincode: c.pincode, mobile: c.business_mobile ?? c.user_mobile, email: c.business_email ?? c.user_email,
    contactName: c.contact_name,
  }
}

export type StoreSettings = { profile: StoreProfile; theme: StoreTheme; bill: BillSettings; checkout: { allowBackorder: boolean } }

export async function getStoreSettings(q: Queryable, store: Pick<StoreRow, 'id' | 'name'>): Promise<StoreSettings> {
  const [row] = await q.query<any>('select profile, theme, bill_settings, checkout_settings from store_settings where store_id = $1', [store.id])
  const bill = billSettingsSchema.safeParse({ prefix: defaultPrefix(store.name), ...(row?.bill_settings ?? {}) })
  const checkout = checkoutSettingsSchema.safeParse(row?.checkout_settings ?? {})
  return {
    profile: (row?.profile ?? {}) as StoreProfile,
    theme: normalizeTheme(row?.theme),
    bill: bill.success ? bill.data : billSettingsSchema.parse({ prefix: defaultPrefix(store.name) }),
    checkout: checkout.success ? checkout.data : { allowBackorder: false },
  }
}

/** Everything the storefront needs about a store, loaded once per request. */
export const getStorefront = cache(async (host: string) => {
  const store = await resolveStoreByHost(host)
  if (!store) {
    // No store has claimed the bare platform domain: send people to the panel login, as before.
    if (isPlatformRoot(host)) redirect(appUrl('/'))
    return null
  }
  const db = await getDb()
  const [settings, company] = await Promise.all([getStoreSettings(db, store), getCompany(db, store.admin_id)])
  return { store, settings, company: company!, host }
})
export type Storefront = NonNullable<Awaited<ReturnType<typeof getStorefront>>>

export const isOpenForOrders = (s: Pick<StoreRow, 'status'>) => s.status === 'active' || s.status === 'grace'
