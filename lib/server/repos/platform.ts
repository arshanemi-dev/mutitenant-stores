import 'server-only'
import type { z } from 'zod'
import { ApiError } from '../api'
import { storeHost } from '../env'
import { isUniqueViolation, type Db, type Queryable } from '../db'
import { audit } from '../security/limits'
import { applyPlanLimit, getPlan, parseStart, planUsage, recordPlatformPayment, startSubscription, syncStoreStatus } from './subscriptions'
import { storageUsage } from '../storage'
import { cleanProjectUrl, forgetOwnSupabase, openOwnSupabase, sealOwnSupabase, SELLER_QUOTA_BYTES, testOwnSupabase } from '../storage/sellerSupabase'
import { PERIOD_MONTHS } from '@/lib/shared/periods'
import type { planSchema, storeCreateSchema } from '@/lib/shared/schemas'
import { defaultPrefix } from '@/lib/shared/billNumber'
import { DEFAULT_THEME } from '@/lib/shared/theme'

// Master admin actions (plans/05-master-admin-panel.md).

type StoreInput = z.infer<typeof storeCreateSchema>

export async function createStore(db: Db, input: StoreInput, actorId: string) {
  try {
    return await db.tx(async (q) => {
      const [admin] = await q.query<{ id: string; status: string; max_stores: number | null }>(
        `select u.id, u.status, p.max_stores from platform_users u join admin_profiles p on p.user_id = u.id where u.id = $1 and u.role = 'admin' for update of p`, [input.adminId])
      if (!admin) throw new ApiError(404, 'Admin not found')
      if (admin.max_stores) {
        const [{ n }] = await q.query<{ n: number }>('select count(*)::int as n from stores where admin_id = $1', [input.adminId])
        if (n >= admin.max_stores) throw new ApiError(409, `This seller can have ${admin.max_stores} store${admin.max_stores === 1 ? '' : 's'} and already has ${n}. Raise their store limit first.`, 'STORE_LIMIT', { adminId: 'Store limit reached' })
      }
      const plan = await getPlan(q, input.planId)
      if (!plan || plan.archived_at) throw new ApiError(400, 'Pick an active plan', 'plan', { planId: 'Pick an active plan' })
      const [store] = await q.query<{ id: string }>(
        `insert into stores (admin_id, name, slug, storage_mode, storage_quota_bytes, created_by) values ($1, $2, $3, $4, $5, $6) returning id`,
        [input.adminId, input.name, input.slug, input.storageMode, Math.round(input.storageQuotaGb * 1024 ** 3), actorId])
      await q.query(`insert into store_domains (store_id, host, kind, status, is_primary) values ($1, $2, 'subdomain', 'active', true)`, [store.id, storeHost(input.slug)])
      await q.query(`insert into store_settings (store_id, profile, theme, bill_settings) values ($1, $2::jsonb, $3::jsonb, $4::jsonb)`,
        [store.id, JSON.stringify({ displayName: input.name }), JSON.stringify({ ...DEFAULT_THEME, layout: input.layout }), JSON.stringify({ prefix: defaultPrefix(input.name) })])
      const start = parseStart(input.startDate)
      const sub = await startSubscription(q, {
        storeId: store.id, plan, start, createdBy: actorId,
        status: new Date(`${input.startDate}T00:00:00+05:30`).getTime() > Date.now() ? 'scheduled' : 'active',
        dueOn: input.payment.kind === 'due' ? input.payment.dueOn : null,
      })
      if (input.payment.kind === 'paid' && plan.price_paise > 0) {
        await recordPlatformPayment(q, { storeId: store.id, subscriptionId: sub.id, amountPaise: plan.price_paise, mode: input.payment.mode, reference: input.payment.reference, receivedOn: new Date().toISOString().slice(0, 10), createdBy: actorId })
      }
      await syncStoreStatus(q, store.id)
      await audit(q, { actorType: 'master', actorId, storeId: store.id, action: 'store.create', targetType: 'store', targetId: store.id, after: { ...input } })
      return { id: store.id }
    })
  } catch (e) {
    if (isUniqueViolation(e)) throw new ApiError(409, 'This store address is already taken', 'slug_taken', { slug: 'Already taken' })
    throw e
  }
}

export async function listStores(q: Queryable, o: { search?: string; adminId?: string } = {}) {
  const params: unknown[] = []
  let where = 'true'
  if (o.adminId) { params.push(o.adminId); where += ` and s.admin_id = $${params.length}` }
  if (o.search) { params.push(`%${o.search.toLowerCase()}%`); where += ` and (lower(s.name) like $${params.length} or lower(s.slug) like $${params.length} or lower(p.company_name) like $${params.length})` }
  return q.query<any>(
    `select s.id, s.name, s.slug, s.status, s.storage_mode, s.storage_quota_bytes, s.created_at, s.pause_reason, s.admin_id, p.company_name, u.name as admin_name,
       sub.plan_id, sub.plan_name, sub.status as sub_status, sub.ends_at, sub.payment_status,
       -- what the store may have now: the master's exact limit, else plan + extra (0 without a running plan)
       case when sub.status in ('active', 'grace') then coalesce(s.product_limit, sub.max_products + s.extra_product_slots) else 0 end as max_products,
       exists (select 1 from store_subscriptions x where x.store_id = s.id and x.status = 'scheduled') as has_scheduled,
       (select count(*)::int from products pr where pr.store_id = s.id and pr.status <> 'archived') as products,
       (select count(*)::int from orders o where o.store_id = s.id) as orders,
       (select coalesce(sum(bytes), 0)::bigint from storage_objects so where so.store_id = s.id and so.status = 'stored') as used_bytes,
       (select host from store_domains d where d.store_id = s.id and d.is_primary and d.status = 'active' limit 1) as host
     from stores s join platform_users u on u.id = s.admin_id join admin_profiles p on p.user_id = s.admin_id
     left join lateral (select * from store_subscriptions x where x.store_id = s.id and x.status <> 'scheduled'
                        order by (x.status in ('active', 'grace')) desc, x.starts_at desc limit 1) sub on true
     where ${where} order by s.created_at desc`, params)
}

export async function getStoreDetail(q: Queryable, id: string) {
  const [s] = await q.query<any>('select * from stores where id = $1', [id])
  if (!s) return null
  const [subs, payments, domains, requests, usage] = await Promise.all([
    q.query<any>('select * from store_subscriptions where store_id = $1 order by starts_at desc', [id]),
    q.query<any>('select * from platform_payments where store_id = $1 order by received_on desc, created_at desc', [id]),
    q.query<any>('select * from store_domains where store_id = $1 and status <> $2 order by is_primary desc, created_at', [id, 'removed']),
    q.query<any>(`select r.*, p.name as plan_name from plan_change_requests r left join platform_plans p on p.id = r.wanted_plan_id where r.store_id = $1 order by r.created_at desc limit 10`, [id]),
    storageUsage(q, s),
  ])
  return { store: s, subs, payments, domains, requests, usage }
}

// ── Seller's own Supabase (photos in their project's Storage, always 1 GB) ─────
export type OwnSupabaseInput = { url: string; secretKey?: string; dbUrl?: string }

export async function connectOwnSupabase(db: Db, id: string, input: OwnSupabaseInput, actorId: string) {
  const [s] = await db.query<any>('select * from stores where id = $1', [id])
  if (!s) throw new ApiError(404, 'Store not found')
  const url = cleanProjectUrl(input.url)
  if (!url) throw new ApiError(400, 'Use the project URL, like https://abcd.supabase.co', 'bad_url', { url: 'Like https://abcd.supabase.co' })
  const before = openOwnSupabase(s.own_supabase_enc)
  // Re-saving without typing the secret again keeps the saved one (same project only).
  const secretKey = input.secretKey?.trim() || (before?.url === url ? before.secretKey : '')
  if (!secretKey) throw new ApiError(400, 'Enter the secret key', 'no_key', { secretKey: 'Required' })
  const dbUrl = input.dbUrl?.trim() || (before?.url === url ? before.dbUrl : undefined)
  if (dbUrl && !/^postgres(ql)?:\/\//.test(dbUrl)) throw new ApiError(400, 'The database URL starts with postgresql://', 'bad_db', { dbUrl: 'Starts with postgresql://' })
  const cfg = { url, secretKey, dbUrl }
  const check = await testOwnSupabase(cfg)
  const used = await storageUsage(db, s)
  if (used.usedBytes > SELLER_QUOTA_BYTES) throw new ApiError(409, 'This store already uses more than 1 GB of photos. Remove some first.')
  await db.tx(async (q) => {
    await q.query(`update stores set own_supabase_enc = $2, storage_mode = 'own_supabase', storage_quota_bytes = $3, own_supabase_checked_at = now() where id = $1`,
      [id, sealOwnSupabase(cfg), SELLER_QUOTA_BYTES])
    await audit(q, { actorType: 'master', actorId, storeId: id, action: 'store.own_supabase_connect', targetType: 'store', targetId: id,
      before: { storage_mode: s.storage_mode }, after: { url, bucket: check.bucket, database: check.database } })
  })
  forgetOwnSupabase(id)
  return check
}

/** Back to platform storage. Photos already in the seller's project stay there and keep showing. */
export async function disconnectOwnSupabase(db: Db, id: string, actorId: string) {
  await db.tx(async (q) => {
    const [s] = await q.query<any>('select storage_mode from stores where id = $1 for update', [id])
    if (!s) throw new ApiError(404, 'Store not found')
    await q.query(`update stores set storage_mode = 'supabase', storage_quota_bytes = $2 where id = $1`, [id, SELLER_QUOTA_BYTES])
    await audit(q, { actorType: 'master', actorId, storeId: id, action: 'store.own_supabase_disconnect', targetType: 'store', targetId: id, before: { storage_mode: s.storage_mode } })
  })
  forgetOwnSupabase(id)
}

/** productLimit: the master's exact product limit (null = follow the plan + extra). Lowering it archives the products over it. */
export async function updateStoreSettings(db: Db, id: string, o: { storageMode?: 'supabase' | 'r2'; storageQuotaGb?: number; extraProductSlots?: number; productLimit?: number | null; suspended?: boolean }, actorId: string) {
  return db.tx(async (q) => {
    let archived = 0
    const [s] = await q.query<any>('select * from stores where id = $1 for update', [id])
    if (!s) throw new ApiError(404, 'Store not found')
    if (s.storage_mode === 'own_supabase' && o.storageMode === undefined && o.storageQuotaGb !== undefined && Math.round(o.storageQuotaGb * 1024 ** 3) !== SELLER_QUOTA_BYTES) {
      throw new ApiError(400, 'A store on the seller’s own Supabase always has 1 GB')
    }
    if (o.storageQuotaGb !== undefined) {
      const bytes = Math.round(o.storageQuotaGb * 1024 ** 3)
      const u = await storageUsage(q, s)
      if (bytes < u.usedBytes) throw new ApiError(409, 'The new limit is lower than what the store already uses')
      await q.query('update stores set storage_quota_bytes = $2 where id = $1', [id, bytes])
    }
    if (o.storageMode) await q.query('update stores set storage_mode = $2 where id = $1', [id, o.storageMode])
    if (o.extraProductSlots !== undefined) await q.query('update stores set extra_product_slots = $2 where id = $1', [id, o.extraProductSlots])
    if (o.productLimit !== undefined) await q.query('update stores set product_limit = $2 where id = $1', [id, o.productLimit])
    if (o.productLimit !== undefined || o.extraProductSlots !== undefined) {
      const u = await planUsage(q, id)
      if (u.sub && (u.sub.status === 'active' || u.sub.status === 'grace') && u.used > u.limit) archived = await applyPlanLimit(q, id, u.limit)
    }
    if (o.suspended !== undefined) {
      if (o.suspended) await q.query(`update stores set status = 'suspended' where id = $1`, [id])
      else {
        await q.query(`update stores set status = 'draft' where id = $1 and status = 'suspended'`, [id])
        await syncStoreStatus(q, id)
      }
    }
    await audit(q, { actorType: 'master', actorId, storeId: id, action: 'store.settings', targetType: 'store', targetId: id,
      before: { storage_mode: s.storage_mode, quota: s.storage_quota_bytes, extra: s.extra_product_slots, productLimit: s.product_limit, status: s.status }, after: { ...o, archived } })
    return { archived }
  })
}

// ── Plans ─────────────────────────────────────────────────────────────────────
type PlanInput = z.infer<typeof planSchema>

export async function createPlan(db: Db, input: PlanInput, actorId: string) {
  try {
    const [p] = await db.query<{ id: string }>(
      `insert into platform_plans (code, name, billing_period, period_months, price_paise, price_includes_gst, max_products, is_public, features, sort_order)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9::text[], (select coalesce(max(sort_order), 0) + 1 from platform_plans)) returning id`,
      [input.code, input.name, input.billingPeriod, PERIOD_MONTHS[input.billingPeriod], input.pricePaise, input.priceIncludesGst, input.maxProducts, input.isPublic, pgTextArray(input.features)])
    await audit(db, { actorType: 'master', actorId, action: 'plan.create', targetType: 'plan', targetId: p.id, after: input })
    return p.id
  } catch (e) {
    if (isUniqueViolation(e)) throw new ApiError(409, 'This plan code is already used', 'code', { code: 'Already used' })
    throw e
  }
}

/** Edits apply to new and renewed subscriptions. Running ones keep their snapshot (plans/06 §1). */
export async function updatePlan(db: Db, id: string, input: PlanInput & { archived?: boolean }, actorId: string) {
  const before = await getPlan(db, id)
  if (!before) throw new ApiError(404, 'Plan not found')
  try {
    await db.query(
      `update platform_plans set code = $2, name = $3, billing_period = $4, period_months = $5, price_paise = $6, price_includes_gst = $7,
         max_products = $8, is_public = $9, features = $10::text[], archived_at = case when $11::boolean then coalesce(archived_at, now()) else null end
       where id = $1`,
      [id, input.code, input.name, input.billingPeriod, PERIOD_MONTHS[input.billingPeriod], input.pricePaise, input.priceIncludesGst, input.maxProducts,
        input.isPublic, pgTextArray(input.features), !!input.archived])
  } catch (e) {
    if (isUniqueViolation(e)) throw new ApiError(409, 'This plan code is already used', 'code', { code: 'Already used' })
    throw e
  }
  await audit(db, { actorType: 'master', actorId, action: 'plan.update', targetType: 'plan', targetId: id, before, after: input })
}

const pgTextArray = (items: string[]) => `{${items.map((i) => `"${i.replace(/(["\\])/g, '\\$1')}"`).join(',')}}`

export async function planStats(q: Queryable) {
  return q.query<any>(
    `select p.*, (select count(*)::int from store_subscriptions s where s.plan_id = p.id and s.status in ('active', 'grace')) as running
     from platform_plans p order by p.archived_at nulls first, p.sort_order, p.period_months`)
}

export async function masterDashboard(q: Queryable) {
  const [[k], expiring, recentPayments, requests] = await Promise.all([
    q.query<any>(
      `select (select count(*)::int from platform_users where role = 'admin') as admins,
         (select count(*)::int from platform_users where role = 'admin' and status = 'invited') as invited,
         (select count(*)::int from stores) as stores,
         (select count(*)::int from stores where status = 'active') as live,
         (select count(*)::int from stores where status in ('grace', 'paused')) as attention,
         (select coalesce(sum(amount_paise), 0)::bigint from platform_payments where status = 'recorded'
            and date_trunc('month', received_on) = date_trunc('month', (now() at time zone 'Asia/Kolkata')::date)) as month_paise,
         (select coalesce(sum(price_paise - discount_paise), 0)::bigint from store_subscriptions where status in ('active', 'grace', 'scheduled') and payment_status <> 'paid') -
         (select coalesce(sum(pp.amount_paise), 0)::bigint from platform_payments pp join store_subscriptions ss on ss.id = pp.subscription_id
            where pp.status = 'recorded' and ss.status in ('active', 'grace', 'scheduled') and ss.payment_status <> 'paid') as due_paise,
         (select coalesce(sum(case period_months when 1 then price_paise when 3 then price_paise / 3 else price_paise / 12 end), 0)::bigint
            from store_subscriptions where status = 'active') as mrr_paise`),
    q.query<any>(
      `select s.id, s.name, s.slug, x.plan_name, x.ends_at, x.status, x.grace_ends_at from store_subscriptions x join stores s on s.id = x.store_id
       where x.status in ('active', 'grace') and x.ends_at < now() + interval '10 days' order by x.ends_at limit 8`),
    q.query<any>(
      `select pp.*, s.name as store_name, s.id as store_id from platform_payments pp join stores s on s.id = pp.store_id order by pp.created_at desc limit 6`),
    q.query<any>(
      `select r.*, s.name as store_name, p.name as plan_name from plan_change_requests r join stores s on s.id = r.store_id
       left join platform_plans p on p.id = r.wanted_plan_id where r.status = 'open' order by r.created_at desc limit 6`),
  ])
  return { kpi: k, expiring, recentPayments, requests }
}

export async function requestPlanChange(db: Db, storeId: string, adminId: string, o: { kind: 'renew' | 'change'; planId?: string; message?: string }) {
  const [open] = await db.query(`select id from plan_change_requests where store_id = $1 and status = 'open'`, [storeId])
  if (open) throw new ApiError(409, 'You already sent a request. The platform team will contact you soon.')
  await db.query('insert into plan_change_requests (store_id, requested_by, wanted_plan_id, kind, message) values ($1, $2, $3, $4, $5)',
    [storeId, adminId, o.planId ?? null, o.kind, o.message ?? null])
  await audit(db, { actorType: 'admin', actorId: adminId, storeId, action: 'plan.request', after: o })
}

export async function closePlanRequest(db: Db, id: string, status: 'done' | 'rejected', actorId: string) {
  await db.query(`update plan_change_requests set status = $2, handled_by = $3, handled_at = now() where id = $1 and status = 'open'`, [id, status, actorId])
}
