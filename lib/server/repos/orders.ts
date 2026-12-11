import 'server-only'
import { ApiError } from '../api'
import { appUrl, storeHost, storeUrl } from '../env'
import type { Db, Queryable } from '../db'
import { audit } from '../security/limits'
import { deliver, queueMessage, type Template } from '../notify'
import type { Company, StoreRow, StoreSettings } from './stores'
import { billShareToken, quoteShareToken } from '../bills/share'
import { computeBill, type BillTotals } from '@/lib/shared/gst'
import { effectivePrice, indexNodes, isActivePath, leafNodes, nodePath, type TreeNode } from '@/lib/shared/priceTree'
import { ORDER_FLOW, type OrderStatus } from '@/lib/shared/schemas'
import { formatINR } from '@/lib/shared/money'

// Orders (plans/16-quotes-themes-inventory.md). An order starts "pending" (open order / quotation,
// see ./quotes.ts), becomes "placed" when the buyer confirms, and is billed when the seller saves
// the invoice. This file: cart pricing, links, messages, status changes and lists.

export type CartItem = { productId: string; nodeId: string | null; qty: number }
export type PricedLine = CartItem & {
  title: string; slug: string; sku: string; variantLabel: string | null; unitPricePaise: number; gstRate: number
  hsn: string | null; unit: string; image: string | null; stock: number | null; minOrderQty: number
  problem: string | null  // blocks the line (gone, option not sold, below minimum order)
  warning: string | null  // shown, does not block (e.g. short stock on a quotation)
}

/**
 * Prices cart lines from the database (never from the browser). Only products the storefront shows
 * can be ordered. Short stock blocks the line (`stock: 'block'`) or only warns (`'warn'`, quotations).
 */
export async function priceCart(q: Queryable, storeId: string, items: CartItem[], o: { limit: number; allowBackorder: boolean; stock?: 'block' | 'warn'; moq?: boolean }): Promise<PricedLine[]> {
  const ids = [...new Set(items.map((i) => i.productId))]
  if (!ids.length) return []
  const products = await q.query<any>(
    `with visible as (select id from products where store_id = $1 and status = 'active' order by position desc, created_at desc limit $3)
     select p.id, p.title, p.slug, p.sku, p.base_price_paise, p.gst_rate, p.hsn, p.unit, p.min_order_qty, p.stock from products p join visible v on v.id = p.id
     where p.id = any($2::uuid[])`, [storeId, `{${ids.join(',')}}`, o.limit])
  const byProduct = new Map(products.map((p) => [p.id, p]))
  const nodes = await q.query<TreeNode & { product_id: string }>(
    `select id, product_id, parent_id as "parentId", depth, value, color_hex as "colorHex", price_paise as "pricePaise", sku, stock,
       is_active as "isActive", position from product_nodes where store_id = $1 and product_id = any($2::uuid[])`, [storeId, `{${ids.join(',')}}`])
  const images = await q.query<{ gallery_id: string; url: string }>(
    `select distinct on (gallery_id) gallery_id, variants->>'400' as url from product_images where store_id = $1 and product_id = any($2::uuid[]) order by gallery_id, position`,
    [storeId, `{${ids.join(',')}}`])
  const imageBy = new Map(images.map((i) => [i.gallery_id, i.url]))
  const totals = new Map<string, number>()
  for (const i of items) totals.set(i.productId, (totals.get(i.productId) ?? 0) + i.qty)
  const shortStock = (stock: number | null, qty: number) => (stock === null || stock >= qty ? null : stock > 0 ? `Only ${stock} left` : 'Out of stock')

  return items.map((item) => {
    const p = byProduct.get(item.productId)
    const blank: Omit<PricedLine, 'problem' | 'warning'> = { ...item, title: 'Unavailable product', slug: '', sku: '', variantLabel: null, unitPricePaise: 0, gstRate: 0, hsn: null, unit: 'pcs', image: null, stock: null, minOrderQty: 1 }
    if (!p) return { ...blank, problem: 'This product is no longer available', warning: null }
    const own = nodes.filter((n) => n.product_id === p.id)
    const base = { ...blank, title: p.title, slug: p.slug, sku: p.sku, gstRate: Number(p.gst_rate), hsn: p.hsn, unit: p.unit, minOrderQty: p.min_order_qty,
      unitPricePaise: Number(p.base_price_paise), image: imageBy.get(p.id) ?? null, stock: p.stock == null ? null : Number(p.stock) }
    let problem: string | null = null
    if (own.length === 0) {
      if (item.nodeId) problem = 'Please pick this item again'
    } else {
      const { byId } = indexNodes(own)
      const leaf = item.nodeId ? byId.get(item.nodeId) : undefined
      const isLeaf = leaf && leafNodes(own).some((l) => l.id === leaf.id)
      if (!leaf || !isLeaf) return { ...base, problem: 'Please choose the options again', warning: null }
      const path = nodePath(leaf.id, byId)
      base.variantLabel = path.map((n) => n.value).join(' / ')
      base.sku = leaf.sku ?? p.sku
      base.unitPricePaise = effectivePrice(leaf.id, byId, Number(p.base_price_paise)).pricePaise
      base.stock = leaf.stock ?? 0
      base.image = imageBy.get(path[0].id) ?? base.image
      if (!isActivePath(leaf.id, byId)) problem = 'This option is not available now'
    }
    let warning: string | null = null
    const short = problem || o.allowBackorder ? null : shortStock(base.stock, item.qty)
    if (short) { if ((o.stock ?? 'block') === 'block') problem = short; else warning = short }
    if (!problem && o.moq !== false && (totals.get(p.id) ?? 0) < p.min_order_qty) problem = `Minimum order is ${p.min_order_qty} ${p.unit}`
    return { ...base, problem, warning }
  })
}

export function billFor(lines: Array<{ unitPricePaise: number; qty: number; gstRate: number; discountPaise?: number }>, settings: StoreSettings, company: Company, placeOfSupply: string): BillTotals {
  return computeBill(lines.map((l) => ({ unitPricePaise: l.unitPricePaise, qty: l.qty, gstRate: l.gstRate, discountPaise: l.discountPaise ?? 0 })), {
    mode: settings.bill.priceMode, sellerStateCode: company.stateCode, placeOfSupply, charged: !!company.gstin, roundOff: settings.bill.roundOff,
  })
}

// ── Links ─────────────────────────────────────────────────────────────────────
export async function storePrimaryHost(q: Queryable, store: Pick<StoreRow, 'id' | 'slug'>) {
  const [d] = await q.query<{ host: string }>(`select host from store_domains where store_id = $1 and kind = 'custom' and status = 'active' and is_primary limit 1`, [store.id])
  return d?.host ?? storeHost(store.slug)
}

export async function billShareUrl(q: Queryable, store: Pick<StoreRow, 'id' | 'slug'>, orderId: string) {
  const [inv] = await q.query<{ id: string; share_salt: string; share_revoked_at: Date | null }>(
    'select id, share_salt, share_revoked_at from invoices where store_id = $1 and order_id = $2', [store.id, orderId])
  if (!inv || inv.share_revoked_at) return null
  return storeUrl(await storePrimaryHost(q, store), `/bill/${billShareToken(inv.id, inv.share_salt)}`)
}

/** The quotation link anyone can open (read-only): /q/{orderId}.{signature} */
export async function quoteShareUrl(q: Queryable, store: Pick<StoreRow, 'id' | 'slug'>, orderId: string) {
  const [o] = await q.query<{ share_salt: string }>('select share_salt from orders where store_id = $1 and id = $2', [store.id, orderId])
  if (!o) return null
  return storeUrl(await storePrimaryHost(q, store), `/q/${quoteShareToken(orderId, o.share_salt)}`)
}

export const adminOrderUrl = (store: Pick<StoreRow, 'slug'>, orderId: string) => appUrl(`/admin/${store.slug}/orders/${orderId}`)

// ── WhatsApp messages (outbox; the dev inbox in development) ──────────────────
async function sellerTeam(db: Db, store: StoreRow, withAdmin: boolean) {
  const out: Array<{ mobile: string; key: string }> = []
  const managers = await db.query<{ id: string; mobile: string }>('select id, mobile from seller_managers where store_id = $1 and is_active and verified_at is not null', [store.id])
  for (const m of managers) out.push({ mobile: m.mobile, key: `m:${m.id}` })
  if (withAdmin) {
    const [a] = await db.query<{ mobile: string | null }>('select mobile from platform_users where id = $1 and mobile_verified_at is not null', [store.admin_id])
    if (a?.mobile && !managers.some((m) => m.mobile === a.mobile)) out.push({ mobile: a.mobile, key: 'admin' })
  }
  return out
}

async function send(db: Db, storeId: string, to: string, template: Template, payload: Record<string, unknown>, key: string) {
  const id = await queueMessage(db, { storeId, channel: 'whatsapp', to, template, payload, idempotencyKey: key })
  if (id) await deliver(db, id).catch(() => false)
}

async function orderPayload(db: Db, store: StoreRow, orderId: string) {
  const [o] = await db.query<any>(
    `select o.order_no, o.total_paise, o.version, o.buyer_snapshot, c.mobile, c.name, c.company_name,
       (select count(*)::int from order_items i where i.order_id = o.id) as items
     from orders o join customers c on c.id = o.customer_id where o.store_id = $1 and o.id = $2`, [store.id, orderId])
  if (!o) return null
  return { o, payload: { store: store.name, orderNo: o.order_no, items: o.items, total: formatINR(Number(o.total_paise)), buyer: o.buyer_snapshot?.companyName || o.company_name || o.name || o.mobile } }
}

/** Tells the seller team (verified managers + the admin) about an open order: new, changed by the buyer, or confirmed. */
export async function notifyTeam(db: Db, store: StoreRow, orderId: string, template: 'quote_new' | 'quote_updated' | 'order_confirmed') {
  const p = await orderPayload(db, store, orderId)
  if (!p) return
  const payload = { ...p.payload, link: adminOrderUrl(store, orderId) }
  for (const t of await sellerTeam(db, store, true)) await send(db, store.id, t.mobile, template, payload, `${template}:${orderId}:v${p.o.version}:${t.key}`)
}

/** Tells the buyer the seller changed their quotation. */
export async function notifyBuyerQuote(db: Db, store: StoreRow, orderId: string) {
  const p = await orderPayload(db, store, orderId)
  if (!p?.o.mobile) return
  await send(db, store.id, p.o.mobile, 'quote_to_buyer', { ...p.payload, link: await quoteShareUrl(db, store, orderId) }, `quote_to_buyer:${orderId}:v${p.o.version}`)
}

/** Sends a new bill to the seller team and (by setting) the buyer. */
export async function notifyBill(db: Db, store: StoreRow, settings: StoreSettings, orderId: string) {
  const p = await orderPayload(db, store, orderId)
  const link = await billShareUrl(db, store, orderId)
  if (!p || !link) return
  const payload = { ...p.payload, link }
  for (const t of await sellerTeam(db, store, settings.bill.sendToAdmin)) await send(db, store.id, t.mobile, 'new_order_bill', payload, `bill:${orderId}:${t.key}`)
  if (settings.bill.sendToCustomer && p.o.mobile) await send(db, store.id, p.o.mobile, 'order_bill_customer', payload, `bill:${orderId}:buyer`)
  await db.query('update seller_managers set last_sent_at = now() where store_id = $1 and is_active and verified_at is not null', [store.id])
}

// ── Stock back in (cancel, return, reopen) ────────────────────────────────────
export async function restockOrder(q: Queryable, storeId: string, orderId: string, reason: 'cancel' | 'return' | 'reopen', actorId: string | null) {
  const items = await q.query<{ product_id: string; node_id: string | null; qty: number }>('select product_id, node_id, qty from order_items where store_id = $1 and order_id = $2', [storeId, orderId])
  for (const it of items) {
    const [row] = it.node_id
      ? await q.query<{ stock: number | null }>('update product_nodes set stock = stock + $3 where store_id = $1 and id = $2 and stock is not null returning stock', [storeId, it.node_id, it.qty])
      : await q.query<{ stock: number | null }>('update products set stock = stock + $3 where store_id = $1 and id = $2 and stock is not null returning stock', [storeId, it.product_id, it.qty])
    if (!row) continue
    await q.query(
      `insert into inventory_movements (store_id, product_id, node_id, delta, reason, ref_type, ref_id, actor_id, stock_after) values ($1, $2, $3, $4, $5, 'order', $6, $7, $8)`,
      [storeId, it.product_id, it.node_id, it.qty, reason, orderId, actorId, row.stock])
  }
}

// ── Status changes (seller) ───────────────────────────────────────────────────
export async function changeOrderStatus(db: Db, storeId: string, orderId: string, to: OrderStatus, actor: { type: 'admin'; id: string }, note?: string) {
  await db.tx(async (q) => {
    const [o] = await q.query<{ status: OrderStatus; total_paise: number; customer_id: string; order_no: string; invoiced: boolean }>(
      `select status, total_paise, customer_id, order_no, exists (select 1 from invoices i where i.order_id = orders.id) as invoiced
       from orders where store_id = $1 and id = $2 for update`, [storeId, orderId])
    if (!o) throw new ApiError(404, 'Order not found')
    if (!ORDER_FLOW[o.status].includes(to)) throw new ApiError(409, `An order that is "${o.status}" can't become "${to}"`)
    await q.query('update orders set status = $3, version = version + 1 where store_id = $1 and id = $2', [storeId, orderId, to])
    await q.query('insert into order_events (store_id, order_id, from_status, to_status, note, actor_type, actor_id) values ($1, $2, $3, $4, $5, $6, $7)',
      [storeId, orderId, o.status, to, note ?? null, actor.type, actor.id])
    if ((to === 'cancelled' || to === 'returned') && o.status !== 'pending') {
      // A pending order never took stock; a placed one did.
      await restockOrder(q, storeId, orderId, to === 'cancelled' ? 'cancel' : 'return', actor.id)
      if (o.invoiced) {
        // The bill is cancelled by a credit note; money already received becomes the customer's advance.
        await q.query(
          `insert into ledger_entries (store_id, customer_id, kind, amount_paise, order_id, entry_date, note, created_by) values ($1, $2, 'credit_note', $3, $4, current_date, $5, $6)`,
          [storeId, o.customer_id, -Number(o.total_paise), orderId, `${to === 'cancelled' ? 'Cancelled' : 'Returned'}: ${o.order_no}`, actor.id])
        await q.query('delete from payment_allocations where store_id = $1 and order_id = $2', [storeId, orderId])
        await q.query(`update orders set payment_status = 'unpaid' where store_id = $1 and id = $2`, [storeId, orderId])
      }
    }
    await audit(q, { actorType: 'admin', actorId: actor.id, storeId, action: 'order.status', targetType: 'order', targetId: orderId, before: { status: o.status }, after: { status: to, note } })
  })
}

/** A placed order with no bill yet goes back to "open", so seller and buyer can change it. Stock comes back. */
export async function reopenOrder(db: Db, storeId: string, orderId: string, actorId: string) {
  try {
    await db.tx(async (q) => {
      const [o] = await q.query<{ status: string; invoiced: boolean }>(
        `select status, exists (select 1 from invoices i where i.order_id = orders.id) as invoiced from orders where store_id = $1 and id = $2 for update`, [storeId, orderId])
      if (!o) throw new ApiError(404, 'Order not found')
      if (o.status !== 'placed') throw new ApiError(409, 'Only a placed order that is not yet confirmed can be reopened')
      if (o.invoiced) throw new ApiError(409, 'This order already has a bill, so it can’t be reopened. Cancel it instead.')
      await restockOrder(q, storeId, orderId, 'reopen', actorId)
      await q.query(`update orders set status = 'pending', confirmed_at = null, version = version + 1 where store_id = $1 and id = $2`, [storeId, orderId])
      await q.query(`insert into order_events (store_id, order_id, from_status, to_status, note, actor_type, actor_id) values ($1, $2, 'placed', 'pending', 'Reopened for changes by the seller', 'admin', $3)`, [storeId, orderId, actorId])
      await audit(q, { actorType: 'admin', actorId, storeId, action: 'order.reopen', targetType: 'order', targetId: orderId })
    })
  } catch (e) {
    if ((e as { code?: string })?.code === '23505') throw new ApiError(409, 'This buyer already has another open order. Finish or cancel that one first.')
    throw e
  }
}

// ── Reads ────────────────────────────────────────────────────────────────────
const BILLED = 'exists (select 1 from invoices iv where iv.store_id = o.store_id and iv.order_id = o.id)'

export async function listOrders(q: Queryable, storeId: string, o: { status?: string; search?: string; customerId?: string; payment?: string; page?: number; pageSize?: number }) {
  const page = Math.max(1, o.page ?? 1)
  const size = Math.min(100, o.pageSize ?? 25)
  const params: unknown[] = [storeId]
  let where = 'o.store_id = $1'
  if (o.status === 'open') where += ` and o.status in ('placed', 'confirmed', 'packed', 'dispatched')`
  else if (o.status === 'to_bill') where += ` and o.status not in ('pending', 'cancelled', 'returned') and not ${BILLED}`
  else if (o.status) { params.push(o.status); where += ` and o.status = $${params.length}` }
  if (o.payment) { params.push(o.payment); where += ` and o.payment_status = $${params.length} and o.status not in ('pending', 'cancelled', 'returned') and ${BILLED}` }
  if (o.customerId) { params.push(o.customerId); where += ` and o.customer_id = $${params.length}` }
  if (o.search) {
    params.push(`%${o.search.toLowerCase()}%`)
    const p = `$${params.length}`
    where += ` and (lower(o.order_no) like ${p} or lower(coalesce(o.buyer_snapshot->>'companyName', '')) like ${p} or coalesce(c.mobile, '') like ${p} or lower(coalesce(c.company_name, '')) like ${p}
      or exists (select 1 from invoices iv where iv.order_id = o.id and lower(iv.invoice_no) like ${p}))`
  }
  const from = 'from orders o join customers c on c.store_id = o.store_id and c.id = o.customer_id'
  const [{ total }] = await q.query<{ total: number }>(`select count(*)::int as total ${from} where ${where}`, params)
  params.push(size, (page - 1) * size)
  const rows = await q.query<any>(
    `select o.id, o.order_no, o.status, o.payment_status, o.total_paise, o.placed_at, o.updated_at,
       coalesce(nullif(o.buyer_snapshot->>'companyName', ''), c.company_name, c.name, c.mobile) as company,
       c.name as customer_name, c.mobile, o.customer_id,
       (select invoice_no from invoices iv where iv.order_id = o.id) as invoice_no,
       (select count(*)::int from order_items i where i.order_id = o.id) as items,
       coalesce((select sum(amount_paise) from payment_allocations a where a.order_id = o.id), 0)::bigint as paid_paise
     ${from} where ${where} order by (o.status = 'pending') desc, o.placed_at desc limit $${params.length - 1} offset $${params.length}`, params)
  return { rows, total, page, pageSize: size }
}

export async function orderCounts(q: Queryable, storeId: string) {
  const [c] = await q.query<{ pending: number; to_bill: number; to_ship: number }>(
    `select count(*) filter (where o.status = 'pending')::int as pending,
       count(*) filter (where o.status not in ('pending', 'cancelled', 'returned') and not ${BILLED})::int as to_bill,
       count(*) filter (where o.status in ('placed', 'confirmed', 'packed'))::int as to_ship
     from orders o where o.store_id = $1`, [storeId])
  return c
}

export async function getOrder(q: Queryable, storeId: string, orderId: string) {
  const [order] = await q.query<any>('select * from orders where store_id = $1 and id = $2', [storeId, orderId])
  if (!order) return null
  const [items, events, [invoice], allocations] = await Promise.all([
    q.query<any>(
      `select i.*, p.slug, n.stock as node_stock, p.stock as product_stock from order_items i
       left join products p on p.id = i.product_id left join product_nodes n on n.id = i.node_id
       where i.store_id = $1 and i.order_id = $2 order by i.position, i.title`, [storeId, orderId]),
    q.query<any>('select * from order_events where store_id = $1 and order_id = $2 order by created_at', [storeId, orderId]),
    q.query<any>('select * from invoices where store_id = $1 and order_id = $2', [storeId, orderId]),
    q.query<any>(
      `select a.amount_paise, p.id, p.mode, p.reference, p.received_on from payment_allocations a join payments p on p.id = a.payment_id
       where a.store_id = $1 and a.order_id = $2 order by p.received_on`, [storeId, orderId]),
  ])
  const paid = allocations.reduce((s, a) => s + Number(a.amount_paise), 0)
  return { order, items, events, invoice: invoice ?? null, allocations, paidPaise: paid }
}

export async function listCustomerOrders(q: Queryable, storeId: string, customerId: string) {
  return q.query<any>(
    `select o.id, o.order_no, o.status, o.payment_status, o.total_paise, o.placed_at,
       (select invoice_no from invoices iv where iv.order_id = o.id) as invoice_no,
       (select count(*)::int from order_items i where i.order_id = o.id) as items,
       (select string_agg(title, ', ' order by position) from (select title, position from order_items i where i.order_id = o.id order by position limit 3) t) as titles,
       (select image_url from order_items i where i.order_id = o.id and image_url is not null order by position limit 1) as image
     from orders o where o.store_id = $1 and o.customer_id = $2 order by (o.status = 'pending') desc, o.placed_at desc limit 200`, [storeId, customerId])
}

/** Numbers for the admin dashboard. Days are counted in IST. Sales = orders the buyer confirmed. */
export async function dashboardStats(q: Queryable, storeId: string) {
  const ist = `(placed_at at time zone 'Asia/Kolkata')::date`
  const today = `(now() at time zone 'Asia/Kolkata')::date`
  const live = `status not in ('pending', 'cancelled', 'returned')`
  const [[k], days, top, lowStock, recent, [dues], counts] = await Promise.all([
    q.query<any>(
      `select
         coalesce(sum(total_paise) filter (where ${ist} = ${today} and ${live}), 0)::bigint as today_paise,
         count(*) filter (where ${ist} = ${today} and ${live})::int as today_orders,
         coalesce(sum(total_paise) filter (where date_trunc('month', placed_at at time zone 'Asia/Kolkata') = date_trunc('month', now() at time zone 'Asia/Kolkata') and ${live}), 0)::bigint as month_paise,
         count(*) filter (where date_trunc('month', placed_at at time zone 'Asia/Kolkata') = date_trunc('month', now() at time zone 'Asia/Kolkata') and ${live})::int as month_orders,
         coalesce(sum(total_paise) filter (where ${live}), 0)::bigint as all_paise
       from orders where store_id = $1`, [storeId]),
    q.query<{ day: string; paise: number; orders: number }>(
      `select ${ist}::text as day, coalesce(sum(total_paise), 0)::bigint as paise, count(*)::int as orders
       from orders where store_id = $1 and ${live} and placed_at > now() - interval '31 days' group by 1 order by 1`, [storeId]),
    q.query<any>(
      `select i.product_id, max(i.title) as title, sum(i.qty)::int as qty, sum(i.total_paise)::bigint as paise
       from order_items i join orders o on o.id = i.order_id
       where i.store_id = $1 and o.${live} and o.placed_at > now() - interval '30 days' group by i.product_id order by paise desc limit 5`, [storeId]),
    q.query<any>(
      `select n.id, n.sku, n.stock, p.title, p.id as product_id, p.low_stock_at,
         (select string_agg(a.value, ' / ' order by a.depth) from product_nodes a where a.id in (n.id, n.parent_id, (select parent_id from product_nodes x where x.id = n.parent_id))) as label
       from product_nodes n join products p on p.id = n.product_id
       where n.store_id = $1 and p.status = 'active' and n.sku is not null and n.is_active and coalesce(n.stock, 0) <= p.low_stock_at
       order by n.stock asc limit 8`, [storeId]),
    q.query<any>(
      `select id, order_no, status, payment_status, total_paise, placed_at, coalesce(nullif(buyer_snapshot->>'companyName', ''), buyer_snapshot->>'mobile') as company
       from orders where store_id = $1 order by updated_at desc limit 6`, [storeId]),
    q.query<any>(
      `select coalesce(sum(amount_paise), 0)::bigint as receivable_paise,
         coalesce(-sum(amount_paise) filter (where kind = 'payment' and date_trunc('month', entry_date) = date_trunc('month', (now() at time zone 'Asia/Kolkata')::date)), 0)::bigint as collected_month_paise
       from ledger_entries where store_id = $1`, [storeId]),
    orderCounts(q, storeId),
  ])
  const series: Array<{ day: string; paise: number; orders: number }> = []
  const byDay = new Map(days.map((d) => [d.day, d]))
  const now = new Date(Date.now() + 5.5 * 3600 * 1000)
  for (let i = 29; i >= 0; i--) {
    const d = new Date(now.getTime() - i * 86400 * 1000).toISOString().slice(0, 10)
    const hit = byDay.get(d)
    series.push({ day: d, paise: Number(hit?.paise ?? 0), orders: Number(hit?.orders ?? 0) })
  }
  const [{ n: customers }] = await q.query<{ n: number }>('select count(*)::int as n from customers where store_id = $1', [storeId])
  return { kpi: { ...k, ...dues, ...counts, customers }, series, top, lowStock, recent }
}
