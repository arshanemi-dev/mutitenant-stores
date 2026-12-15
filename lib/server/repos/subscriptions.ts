import 'server-only'
import { ApiError } from '../api'
import type { Db, Queryable } from '../db'
import { audit } from '../security/limits'
import { queueMessage } from '../notify'
import {
  PERIOD_MONTHS, daysLeft, istDate, nextDay, parseISODate, periodBounds, toISODate, type BillingPeriod, type CalDate,
} from '@/lib/shared/periods'
import { formatINR } from '@/lib/shared/money'

// Plans and subscriptions (plans/06-subscription-plans-and-limits.md).

export type Plan = {
  id: string; code: string; name: string; billing_period: BillingPeriod; period_months: number; price_paise: number
  price_includes_gst: boolean; max_products: number; is_public: boolean; features: string[]; archived_at: Date | null
}
export type Subscription = {
  id: string; store_id: string; plan_id: string; plan_name: string; billing_period: BillingPeriod; period_months: number
  price_paise: number; discount_paise: number; max_products: number; status: 'scheduled' | 'active' | 'grace' | 'expired' | 'cancelled'
  starts_at: Date; ends_at: Date; grace_ends_at: Date | null; payment_status: 'unpaid' | 'partly_paid' | 'paid'; due_on: string | null
}

export async function listPlans(q: Queryable, includeArchived = false): Promise<Plan[]> {
  return q.query<Plan>(`select * from platform_plans ${includeArchived ? '' : 'where archived_at is null'} order by sort_order, period_months`)
}

export async function getPlan(q: Queryable, id: string): Promise<Plan | null> {
  const [p] = await q.query<Plan>('select * from platform_plans where id = $1', [id])
  return p ?? null
}

export async function getSetting<T>(q: Queryable, key: string, fallback: T): Promise<T> {
  const [r] = await q.query<{ value: T }>('select value from platform_settings where key = $1', [key])
  return r ? r.value : fallback
}

export const graceDays = (q: Queryable) => getSetting(q, 'grace_days', 7)

/** Running = active or grace. Otherwise the latest one (for history / paused stores). */
export async function currentSubscription(q: Queryable, storeId: string): Promise<Subscription | null> {
  const [s] = await q.query<Subscription>(
    `select * from store_subscriptions where store_id = $1 and status <> 'scheduled'
     order by (status in ('active', 'grace')) desc, starts_at desc limit 1`, [storeId])
  return s ?? null
}

export type PlanUsage = {
  sub: Subscription | null; scheduled: Subscription | null; limit: number; planLimit: number; extra: number; used: number
  /** Exact limit set by the master for this store (replaces plan + extra), or null. */
  override: number | null
  canAdd: boolean; reason: string | null; daysLeft: number | null
}

/** Products limit = the master's exact limit if set, else plan snapshot + extra slots. One product = 1, archived don't count (plans/06 §2). */
export async function planUsage(q: Queryable, storeId: string, now = new Date()): Promise<PlanUsage> {
  const [store] = await q.query<{ extra_product_slots: number; product_limit: number | null; status: string }>('select extra_product_slots, product_limit, status from stores where id = $1', [storeId])
  const sub = await currentSubscription(q, storeId)
  const [scheduled] = await q.query<Subscription>(`select * from store_subscriptions where store_id = $1 and status = 'scheduled' order by starts_at limit 1`, [storeId])
  const [{ used }] = await q.query<{ used: number }>(`select count(*)::int as used from products where store_id = $1 and status <> 'archived'`, [storeId])
  const running = sub && (sub.status === 'active' || sub.status === 'grace') ? sub : null
  const planLimit = running?.max_products ?? 0
  const extra = store?.extra_product_slots ?? 0
  const override = store?.product_limit ?? null
  const limit = running ? override ?? planLimit + extra : 0
  let reason: string | null = null
  if (!running) reason = 'Your store needs an active plan to add products.'
  else if (running.status === 'grace') reason = 'Your plan has ended. Renew it to add or restore products.'
  else if (store?.status === 'paused' || store?.status === 'suspended') reason = 'Your store is paused.'
  else if (used >= limit) reason = `Your plan allows ${limit} products. Archive one or request a bigger plan.`
  return { sub, scheduled: scheduled ?? null, limit, planLimit, extra, override, used, canAdd: !reason, reason, daysLeft: running ? daysLeft(new Date(running.ends_at), now) : null }
}

/** Throws PLAN_LIMIT unless `count` more products fit. Call inside the transaction that holds the store lock. */
export async function assertCanAddProducts(q: Queryable, storeId: string, count = 1) {
  await lockStore(q, storeId)
  const u = await planUsage(q, storeId)
  if (!u.sub || u.sub.status !== 'active') throw new ApiError(409, u.reason ?? 'No active plan', 'PLAN_LIMIT')
  if (u.used + count > u.limit) {
    throw new ApiError(409, `Your plan allows ${u.limit} products (${u.used} used). Archive one or request a bigger plan.`, 'PLAN_LIMIT')
  }
}

/** Per-store lock so two quick "create" clicks can't both pass the count (plans/06 §2 "No race"). */
export async function lockStore(q: Queryable, storeId: string) {
  await q.query('select id from stores where id = $1 for update', [storeId])
}

export async function startSubscription(q: Queryable, o: {
  storeId: string; plan: Plan; start: CalDate; createdBy: string | null; discountPaise?: number
  status?: 'active' | 'scheduled'; dueOn?: string | null; note?: string
}): Promise<Subscription> {
  const { startsAt, endsAt } = periodBounds(o.start, PERIOD_MONTHS[o.plan.billing_period])
  const [sub] = await q.query<Subscription>(
    `insert into store_subscriptions (store_id, plan_id, plan_name, billing_period, period_months, price_paise, discount_paise,
       max_products, status, starts_at, ends_at, due_on, created_by, note)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14) returning *`,
    [o.storeId, o.plan.id, o.plan.name, o.plan.billing_period, o.plan.period_months, o.plan.price_paise, o.discountPaise ?? 0,
      o.plan.max_products, o.status ?? 'active', startsAt.toISOString(), endsAt.toISOString(), o.dueOn ?? null, o.createdBy, o.note ?? null],
  )
  return sub
}

export async function recordPlatformPayment(q: Queryable, o: {
  storeId: string; subscriptionId: string; amountPaise: number; mode: string; reference?: string; receivedOn: string; createdBy: string
}) {
  await q.query(
    `insert into platform_payments (store_id, subscription_id, amount_paise, mode, reference, received_on, created_by)
     values ($1, $2, $3, $4, $5, $6, $7)`,
    [o.storeId, o.subscriptionId, o.amountPaise, o.mode, o.reference ?? null, o.receivedOn, o.createdBy])
  const [{ paid }] = await q.query<{ paid: number }>(
    `select coalesce(sum(amount_paise), 0)::bigint as paid from platform_payments where subscription_id = $1 and status = 'recorded'`, [o.subscriptionId])
  const [sub] = await q.query<{ price_paise: number; discount_paise: number }>('select price_paise, discount_paise from store_subscriptions where id = $1', [o.subscriptionId])
  const due = sub.price_paise - sub.discount_paise
  await q.query('update store_subscriptions set payment_status = $2 where id = $1',
    [o.subscriptionId, paid >= due ? 'paid' : paid > 0 ? 'partly_paid' : 'unpaid'])
}

/** Store status follows its subscription, unless the master paused or suspended it by hand. */
export async function syncStoreStatus(q: Queryable, storeId: string) {
  const [store] = await q.query<{ status: string; pause_reason: string | null; admin_status: string }>(
    `select s.status, s.pause_reason, u.status as admin_status from stores s join platform_users u on u.id = s.admin_id where s.id = $1`, [storeId])
  if (!store || store.status === 'suspended') return
  const [running] = await q.query<{ status: string }>(`select status from store_subscriptions where store_id = $1 and status in ('active', 'grace')`, [storeId])
  const [{ ended }] = await q.query<{ ended: number }>(`select count(*)::int as ended from store_subscriptions where store_id = $1 and status = 'expired'`, [storeId])
  let next: string
  if (store.pause_reason) next = 'paused'
  else if (running?.status === 'grace') next = 'grace'
  else if (running) next = store.admin_status === 'active' ? 'active' : 'draft'
  else next = ended ? 'paused' : 'draft'
  if (next !== store.status) {
    await q.query(`update stores set status = $2, went_live_at = coalesce(went_live_at, case when $2 = 'active' then now() end) where id = $1`, [storeId, next])
  }
}

/** Archive products over a (smaller) limit, keeping the chosen ones or the most recently updated. */
export async function applyPlanLimit(q: Queryable, storeId: string, limit: number, keepIds: string[] = []) {
  const rows = await q.query<{ id: string }>(
    `select id from products where store_id = $1 and status <> 'archived'
     order by (id = any($2::uuid[])) desc, updated_at desc`, [storeId, `{${keepIds.join(',')}}`])
  const extra = rows.slice(limit).map((r) => r.id)
  if (extra.length) {
    await q.query(`update products set status = 'archived', archived_reason = 'plan_limit' where store_id = $1 and id = any($2::uuid[])`,
      [storeId, `{${extra.join(',')}}`])
  }
  return extra.length
}

export async function renewSubscription(db: Db, o: { storeId: string; planId: string; actorId: string; discountPaise?: number; paid?: { mode: string; reference?: string } }) {
  return db.tx(async (q) => {
    await lockStore(q, o.storeId)
    const plan = await getPlan(q, o.planId)
    if (!plan || plan.archived_at) throw new ApiError(400, 'Pick an active plan')
    const [running] = await q.query<Subscription>(`select * from store_subscriptions where store_id = $1 and status in ('active', 'grace')`, [o.storeId])
    const [already] = await q.query(`select id from store_subscriptions where store_id = $1 and status = 'scheduled'`, [o.storeId])
    if (already) throw new ApiError(409, 'A renewal is already scheduled for this store')
    let sub: Subscription
    if (running && running.status === 'active') {
      sub = await startSubscription(q, { storeId: o.storeId, plan, start: nextDay(istDate(new Date(running.ends_at))), createdBy: o.actorId, discountPaise: o.discountPaise, status: 'scheduled' })
    } else {
      if (running) await q.query(`update store_subscriptions set status = 'expired' where id = $1`, [running.id])
      sub = await startSubscription(q, { storeId: o.storeId, plan, start: istDate(new Date()), createdBy: o.actorId, discountPaise: o.discountPaise })
      await q.query(`update stores set pause_reason = null where id = $1 and pause_reason = 'plan_expired'`, [o.storeId])
      await enforceLimitAfterChange(q, o.storeId, sub)
    }
    if (o.paid) await recordPlatformPayment(q, { storeId: o.storeId, subscriptionId: sub.id, amountPaise: Math.max(1, sub.price_paise - sub.discount_paise), mode: o.paid.mode, reference: o.paid.reference, receivedOn: toISODate(istDate(new Date())), createdBy: o.actorId })
    await syncStoreStatus(q, o.storeId)
    await audit(q, { actorType: 'master', actorId: o.actorId, storeId: o.storeId, action: 'subscription.renew', targetType: 'subscription', targetId: sub.id, after: { plan: plan.name, starts: sub.starts_at, ends: sub.ends_at } })
    return sub
  })
}

/** Upgrade/downgrade now: the new period starts today (no automatic pro-rata; master types a discount). */
export async function changePlanNow(db: Db, o: { storeId: string; planId: string; actorId: string; discountPaise?: number }) {
  return db.tx(async (q) => {
    await lockStore(q, o.storeId)
    const plan = await getPlan(q, o.planId)
    if (!plan || plan.archived_at) throw new ApiError(400, 'Pick an active plan')
    await q.query(`update store_subscriptions set status = 'cancelled' where store_id = $1 and status in ('active', 'grace', 'scheduled')`, [o.storeId])
    const sub = await startSubscription(q, { storeId: o.storeId, plan, start: istDate(new Date()), createdBy: o.actorId, discountPaise: o.discountPaise })
    const archived = await enforceLimitAfterChange(q, o.storeId, sub)
    await q.query(`update stores set pause_reason = null where id = $1 and pause_reason = 'plan_expired'`, [o.storeId])
    await syncStoreStatus(q, o.storeId)
    await audit(q, { actorType: 'master', actorId: o.actorId, storeId: o.storeId, action: 'subscription.change', targetType: 'subscription', targetId: sub.id, after: { plan: plan.name, archived } })
    return { sub, archived }
  })
}

async function enforceLimitAfterChange(q: Queryable, storeId: string, sub: Subscription) {
  const [{ extra, exact }] = await q.query<{ extra: number; exact: number | null }>('select extra_product_slots as extra, product_limit as exact from stores where id = $1', [storeId])
  return applyPlanLimit(q, storeId, exact ?? sub.max_products + extra)
}

/**
 * The subscription clock (plans/06 §5). Each step only moves rows forward, so running it twice
 * changes nothing. Called hourly by /api/cron/run (and by tests with a fake `now`).
 */
export async function runSubscriptionClock(db: Db, now = new Date()) {
  const nowIso = now.toISOString()
  const grace = await graceDays(db)
  const touched = new Set<string>()

  // 1. scheduled → active
  for (const s of await db.query<Subscription>(`select * from store_subscriptions where status = 'scheduled' and starts_at <= $1`, [nowIso])) {
    await db.tx(async (q) => {
      await lockStore(q, s.store_id)
      await q.query(`update store_subscriptions set status = 'expired' where store_id = $1 and status in ('active', 'grace')`, [s.store_id])
      await q.query(`update store_subscriptions set status = 'active' where id = $1`, [s.id])
      await enforceLimitAfterChange(q, s.store_id, s)
      await q.query(`update stores set pause_reason = null where id = $1 and pause_reason = 'plan_expired'`, [s.store_id])
    })
    touched.add(s.store_id)
  }
  // 2. active → grace
  for (const s of await db.query<Subscription>(
    `update store_subscriptions set status = 'grace', grace_ends_at = ends_at + ($2 || ' days')::interval
     where status = 'active' and ends_at < $1 returning *`, [nowIso, String(grace)])) {
    touched.add(s.store_id)
    await remind(db, s, 'grace_started')
  }
  // 3. grace → expired, store paused
  for (const s of await db.query<Subscription>(
    `update store_subscriptions set status = 'expired' where status = 'grace' and grace_ends_at < $1 returning *`, [nowIso])) {
    await db.query(`update stores set pause_reason = 'plan_expired' where id = $1 and pause_reason is null`, [s.store_id])
    touched.add(s.store_id)
  }
  for (const id of touched) await syncStoreStatus(db, id)

  // 4. reminders 7 / 3 / 1 days before the end (idempotent keys)
  const days = await getSetting<number[]>(db, 'reminder_days', [7, 3, 1])
  for (const s of await db.query<Subscription>(`select * from store_subscriptions where status = 'active'`)) {
    const left = daysLeft(new Date(s.ends_at), now)
    if (days.includes(left)) await remind(db, s, `ends_in_${left}`)
  }
  for (const s of await db.query<Subscription>(`select * from store_subscriptions where status = 'grace'`)) {
    if (s.grace_ends_at && daysLeft(new Date(s.grace_ends_at), now) === 1) await remind(db, s, 'pause_tomorrow')
  }
  return { storesChanged: touched.size }
}

async function remind(db: Db, s: Subscription, kind: string) {
  const [a] = await db.query<{ mobile: string | null; email: string; store_name: string }>(
    `select u.mobile, u.email, st.name as store_name from stores st join platform_users u on u.id = st.admin_id where st.id = $1`, [s.store_id])
  if (!a) return
  const payload = { kind, store: a.store_name, plan: s.plan_name, endsOn: toISODate(istDate(new Date(s.ends_at))), price: formatINR(s.price_paise) }
  if (a.mobile) await queueMessage(db, { storeId: s.store_id, channel: 'whatsapp', to: a.mobile, template: 'plan_reminder', payload, idempotencyKey: `remind:${s.id}:${kind}:wa` })
  await queueMessage(db, { storeId: s.store_id, channel: 'email', to: a.email, template: 'plan_reminder', payload, idempotencyKey: `remind:${s.id}:${kind}:email` })
}

export function parseStart(s: string): CalDate {
  const d = parseISODate(s)
  if (!d) throw new ApiError(400, 'Pick a valid start date')
  return d
}
