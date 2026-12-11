import 'server-only'
import type { z } from 'zod'
import { ApiError } from '../api'
import { isUniqueViolation, type Db, type Queryable } from '../db'
import { audit } from '../security/limits'
import type { Address, customerSchema } from '@/lib/shared/schemas'
import { isEmail, normalizeMobile } from '@/lib/shared/text'

// Customers belong to one store. A customer is made at checkout (OTP) or by the admin.

export type CustomerRow = {
  id: string; store_id: string; name: string; company_name: string | null; gstin: string | null
  mobile: string | null; email: string | null; source: 'checkout' | 'admin'; status: 'active' | 'blocked'; created_at: Date
}

/** "98765 43210" / "a@b.com" → the stored form, or null. */
export function parseIdentifier(raw: string): { mobile?: string; email?: string } | null {
  const v = raw.trim()
  if (isEmail(v.toLowerCase())) return { email: v.toLowerCase() }
  const m = normalizeMobile(v)
  return m ? { mobile: m } : null
}

export async function findCustomer(q: Queryable, storeId: string, id: { mobile?: string; email?: string }) {
  const [c] = id.mobile
    ? await q.query<CustomerRow>('select * from customers where store_id = $1 and mobile = $2', [storeId, id.mobile])
    : await q.query<CustomerRow>('select * from customers where store_id = $1 and lower(email) = lower($2)', [storeId, id.email])
  return c ?? null
}

/** Login with OTP makes the account if it is new ("no signup form"). */
export async function findOrCreateCustomer(db: Db, storeId: string, id: { mobile?: string; email?: string }): Promise<CustomerRow> {
  const found = await findCustomer(db, storeId, id)
  if (found) return found
  try {
    const [c] = await db.query<CustomerRow>(
      `insert into customers (store_id, mobile, email, source) values ($1, $2, $3, 'checkout') returning *`,
      [storeId, id.mobile ?? null, id.email ?? null])
    return c
  } catch (e) {
    if (isUniqueViolation(e)) return (await findCustomer(db, storeId, id))!
    throw e
  }
}

export async function getCustomer(q: Queryable, storeId: string, id: string): Promise<CustomerRow | null> {
  const [c] = await q.query<CustomerRow>('select * from customers where store_id = $1 and id = $2', [storeId, id])
  return c ?? null
}

export async function getAddresses(q: Queryable, storeId: string, customerId: string) {
  const rows = await q.query<any>(
    `select kind, address1, address2, city, state_code, pincode from customer_addresses
     where store_id = $1 and customer_id = $2 and is_default order by created_at desc`, [storeId, customerId])
  const pick = (kind: string): Address | null => {
    const r = rows.find((a) => a.kind === kind)
    return r ? { address1: r.address1, address2: r.address2 ?? undefined, city: r.city, stateCode: r.state_code, pincode: r.pincode } : null
  }
  return { billing: pick('billing'), shipping: pick('shipping') }
}

export async function saveAddress(q: Queryable, storeId: string, customerId: string, kind: 'billing' | 'shipping', a: Address) {
  await q.query('update customer_addresses set is_default = false where store_id = $1 and customer_id = $2 and kind = $3', [storeId, customerId, kind])
  await q.query(
    `insert into customer_addresses (store_id, customer_id, kind, address1, address2, city, state_code, pincode)
     values ($1, $2, $3, $4, $5, $6, $7, $8)`, [storeId, customerId, kind, a.address1, a.address2 ?? null, a.city, a.stateCode, a.pincode])
}

type CustomerInput = z.infer<typeof customerSchema>

export async function createCustomer(db: Db, storeId: string, input: CustomerInput, actorId: string): Promise<string> {
  try {
    return await db.tx(async (q) => {
      const [c] = await q.query<{ id: string }>(
        `insert into customers (store_id, name, company_name, gstin, mobile, email, source) values ($1, $2, $3, $4, $5, $6, 'admin') returning id`,
        [storeId, input.name, input.companyName ?? null, input.gstin ?? null, input.mobile ?? null, input.email ?? null])
      if (input.billing) await saveAddress(q, storeId, c.id, 'billing', input.billing)
      await audit(q, { actorType: 'admin', actorId, storeId, action: 'customer.create', targetType: 'customer', targetId: c.id })
      return c.id
    })
  } catch (e) {
    if (isUniqueViolation(e)) throw new ApiError(409, 'A customer with this mobile or email already exists', 'duplicate', { mobile: 'Already used' })
    throw e
  }
}

export async function updateCustomer(db: Db, storeId: string, id: string, input: CustomerInput & { status?: 'active' | 'blocked' }, actorId: string) {
  try {
    await db.tx(async (q) => {
      const before = await getCustomer(q, storeId, id)
      if (!before) throw new ApiError(404, 'Customer not found')
      await q.query(
        `update customers set name = $3, company_name = $4, gstin = $5, mobile = $6, email = $7, status = coalesce($8, status)
         where store_id = $1 and id = $2`,
        [storeId, id, input.name, input.companyName ?? null, input.gstin ?? null, input.mobile ?? null, input.email ?? null, input.status ?? null])
      if (input.billing) await saveAddress(q, storeId, id, 'billing', input.billing)
      if (input.status === 'blocked' && before.status !== 'blocked') {
        await q.query(`update sessions set revoked_at = now(), revoke_reason = 'blocked' where subject_type = 'customer' and subject_id = $1 and revoked_at is null`, [id])
      }
      await audit(q, { actorType: 'admin', actorId, storeId, action: 'customer.update', targetType: 'customer', targetId: id,
        before: { name: before.name, mobile: before.mobile, email: before.email, status: before.status }, after: { ...input, billing: undefined } })
    })
  } catch (e) {
    if (isUniqueViolation(e)) throw new ApiError(409, 'Another customer already uses this mobile or email', 'duplicate', { mobile: 'Already used' })
    throw e
  }
}

/** List with money: billed, paid, balance (from the ledger) and order count. */
export async function listCustomers(q: Queryable, storeId: string, o: { search?: string; page?: number; pageSize?: number; dues?: boolean }) {
  const page = Math.max(1, o.page ?? 1)
  const size = Math.min(100, o.pageSize ?? 25)
  const params: unknown[] = [storeId]
  let where = 'c.store_id = $1'
  if (o.search) {
    params.push(`%${o.search.toLowerCase()}%`)
    const p = `$${params.length}`
    where += ` and (lower(c.name) like ${p} or lower(coalesce(c.company_name, '')) like ${p} or coalesce(c.mobile, '') like ${p} or lower(coalesce(c.email, '')) like ${p})`
  }
  const base = `
    select c.*,
      coalesce((select sum(amount_paise) from ledger_entries l where l.store_id = c.store_id and l.customer_id = c.id), 0)::bigint as balance_paise,
      coalesce((select sum(total_paise) from orders o where o.store_id = c.store_id and o.customer_id = c.id and o.status not in ('pending', 'cancelled', 'returned')
        and exists (select 1 from invoices iv where iv.order_id = o.id)), 0)::bigint as billed_paise,
      (select count(*)::int from orders o where o.store_id = c.store_id and o.customer_id = c.id and o.status <> 'pending') as orders,
      exists (select 1 from orders o where o.store_id = c.store_id and o.customer_id = c.id and o.status = 'pending') as has_open_order,
      (select max(placed_at) from orders o where o.store_id = c.store_id and o.customer_id = c.id) as last_order_at
    from customers c where ${where}`
  const filtered = o.dues ? `select * from (${base}) x where balance_paise > 0` : base
  const [{ total }] = await q.query<{ total: number }>(`select count(*)::int as total from (${filtered}) t`, params)
  params.push(size, (page - 1) * size)
  const rows = await q.query<any>(`${filtered} order by ${o.dues ? 'balance_paise desc' : 'created_at desc'} limit $${params.length - 1} offset $${params.length}`, params)
  return { rows, total, page, pageSize: size }
}
