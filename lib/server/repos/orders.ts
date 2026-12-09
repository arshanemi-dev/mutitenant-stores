import 'server-only'
import type { z } from 'zod'
import { ApiError } from '../api'
import { storeHost, storeUrl } from '../env'
import { isUniqueViolation, type Db, type Queryable } from '../db'
import { randomToken } from '../security/crypto'
import { audit } from '../security/limits'
import { deliver, queueMessage } from '../notify'
import { planUsage } from './subscriptions'
import { saveAddress } from './customers'
import type { Company, StoreRow, StoreSettings } from './stores'
import { billShareToken } from '../bills/share'
import { computeBill, type BillTotals } from '@/lib/shared/gst'
import { financialYear, formatBillNo } from '@/lib/shared/billNumber'
import { effectivePrice, indexNodes, isActivePath, leafNodes, nodePath, type TreeNode } from '@/lib/shared/priceTree'
import { ORDER_FLOW, type OrderStatus, type checkoutSchema } from '@/lib/shared/schemas'
import { formatINR } from '@/lib/shared/money'

// Orders (plans/09-storefront.md "Checkout", plans/10-bills-and-whatsapp.md).

export type CartItem = { productId: string; nodeId: string | null; qty: number }
export type PricedLine = CartItem & {
  title: string; slug: string; sku: string; variantLabel: string | null; unitPricePaise: number; gstRate: number
  hsn: string | null; unit: string; image: string | null; stock: number | null; minOrderQty: number; problem: string | null
}

/** Prices a cart from the database (never from the browser). Only products the storefront shows can be bought. */
export async function priceCart(q: Queryable, storeId: string, items: CartItem[], o: { limit: number; allowBackorder: boolean }): Promise<PricedLine[]> {
  const ids = [...new Set(items.map((i) => i.productId))]
  if (!ids.length) return []
  const products = await q.query<any>(
    `with visible as (select id from products where store_id = $1 and status = 'active' order by position desc, created_at desc limit $3)
     select p.id, p.title, p.slug, p.sku, p.base_price_paise, p.gst_rate, p.hsn, p.unit, p.min_order_qty from products p join visible v on v.id = p.id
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

  return items.map((item) => {
    const p = byProduct.get(item.productId)
    const blank: Omit<PricedLine, 'problem'> = { ...item, title: 'Unavailable product', slug: '', sku: '', variantLabel: null, unitPricePaise: 0, gstRate: 0, hsn: null, unit: 'pcs', image: null, stock: null, minOrderQty: 1 }
    if (!p) return { ...blank, problem: 'This product is no longer available' }
    const own = nodes.filter((n) => n.product_id === p.id)
    const base = { ...blank, title: p.title, slug: p.slug, sku: p.sku, gstRate: Number(p.gst_rate), hsn: p.hsn, unit: p.unit, minOrderQty: p.min_order_qty, unitPricePaise: Number(p.base_price_paise), image: imageBy.get(p.id) ?? null }
    let problem: string | null = null
    if (own.length === 0) {
      if (item.nodeId) problem = 'Please pick this item again'
    } else {
      const { byId } = indexNodes(own)
      const leaf = item.nodeId ? byId.get(item.nodeId) : undefined
      const isLeaf = leaf && leafNodes(own).some((l) => l.id === leaf.id)
      if (!leaf || !isLeaf) return { ...base, problem: 'Please choose the options again' }
      const path = nodePath(leaf.id, byId)
      base.variantLabel = path.map((n) => n.value).join(' / ')
      base.sku = leaf.sku ?? p.sku
      base.unitPricePaise = effectivePrice(leaf.id, byId, Number(p.base_price_paise)).pricePaise
      base.stock = leaf.stock ?? 0
      base.image = imageBy.get(path[0].id) ?? base.image
      if (!isActivePath(leaf.id, byId)) problem = 'This option is not available now'
      else if (!o.allowBackorder && (leaf.stock ?? 0) < item.qty) problem = (leaf.stock ?? 0) > 0 ? `Only ${leaf.stock} left` : 'Out of stock'
    }
    if (!problem && (totals.get(p.id) ?? 0) < p.min_order_qty) problem = `Minimum order is ${p.min_order_qty} ${p.unit}`
    return { ...base, problem }
  })
}

type CheckoutInput = z.infer<typeof checkoutSchema>

export function billFor(lines: Array<Pick<PricedLine, 'unitPricePaise' | 'qty' | 'gstRate'>>, settings: StoreSettings, company: Company, placeOfSupply: string): BillTotals {
  return computeBill(lines.map((l) => ({ unitPricePaise: l.unitPricePaise, qty: l.qty, gstRate: l.gstRate })), {
    mode: settings.bill.priceMode, sellerStateCode: company.stateCode, placeOfSupply, charged: !!company.gstin, roundOff: settings.bill.roundOff,
  })
}

export async function placeOrder(db: Db, ctx: { store: StoreRow; settings: StoreSettings; company: Company; customerId: string; mobile: string | null }, input: CheckoutInput) {
  const { store, settings, company } = ctx
  try {
    return await db.tx(async (q) => {
      const [again] = await q.query<{ id: string; order_no: string; total_paise: number; customer_id: string }>(
        'select id, order_no, total_paise, customer_id from orders where store_id = $1 and idempotency_key = $2', [store.id, input.idempotencyKey])
      if (again) return repeatOf(again, ctx.customerId)

      // Lock the sellable items in a fixed order so two buyers can't both take the last piece.
      const nodeIds = [...new Set(input.items.map((i) => i.nodeId).filter(Boolean))].sort() as string[]
      if (nodeIds.length) await q.query('select id from product_nodes where store_id = $1 and id = any($2::uuid[]) order by id for update', [store.id, `{${nodeIds.join(',')}}`])

      const usage = await planUsage(q, store.id)
      const lines = await priceCart(q, store.id, input.items, { limit: usage.limit, allowBackorder: settings.checkout.allowBackorder })
      const problems = lines.filter((l) => l.problem)
      if (problems.length) {
        throw new ApiError(409, `${problems[0].title}: ${problems[0].problem}`, 'CART_PROBLEM',
          Object.fromEntries(problems.map((l) => [`${l.productId}:${l.nodeId ?? ''}`, l.problem!])))
      }
      const shipping = input.buyer.shipping ?? input.buyer.billing
      const pos = shipping.stateCode
      const bill = billFor(lines, settings, company, pos)
      if (input.expectedTotalPaise !== undefined && input.expectedTotalPaise !== bill.totalPaise) {
        throw new ApiError(409, `Prices changed. The new total is ${formatINR(bill.totalPaise)}. Please check and place the order again.`, 'PRICE_CHANGED')
      }

      const now = new Date()
      const fy = financialYear(now)
      const [{ last_seq }] = await q.query<{ last_seq: number }>(
        `insert into invoice_counters (store_id, fy, last_seq) values ($1, $2, 1)
         on conflict (store_id, fy) do update set last_seq = invoice_counters.last_seq + 1 returning last_seq`, [store.id, fy])
      const billNo = formatBillNo(settings.bill.prefix, fy, last_seq)
      const title = company.gstin ? settings.bill.title : settings.bill.title === 'Tax Invoice' ? 'Bill' : settings.bill.title

      const seller = {
        storeName: store.name, logoUrl: settings.profile.logoUrl ?? null, ...company, gstCharged: !!company.gstin,
        bill: { title, priceMode: settings.bill.priceMode, accountName: settings.bill.accountName, accountNo: settings.bill.accountNo, ifsc: settings.bill.ifsc,
          bankName: settings.bill.bankName, upiId: settings.bill.upiId, terms: settings.bill.terms, paymentNote: settings.bill.paymentNote },
      }
      const buyer = { ...input.buyer, shipping, sameAsBilling: !input.buyer.shipping, mobile: ctx.mobile }

      const [order] = await q.query<{ id: string }>(
        `insert into orders (store_id, order_no, customer_id, idempotency_key, seller_snapshot, buyer_snapshot, place_of_supply, price_mode,
           subtotal_paise, cgst_paise, sgst_paise, igst_paise, round_off_paise, total_paise, notes, placed_at)
         values ($1, $2, $3, $4, $5::jsonb, $6::jsonb, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16) returning id`,
        [store.id, billNo, ctx.customerId, input.idempotencyKey, JSON.stringify(seller), JSON.stringify(buyer), pos, settings.bill.priceMode,
          bill.subtotalPaise, bill.cgstPaise, bill.sgstPaise, bill.igstPaise, bill.roundOffPaise, bill.totalPaise, input.notes ?? null, now.toISOString()])

      for (const [i, l] of lines.entries()) {
        const r = bill.lines[i]
        await q.query(
          `insert into order_items (store_id, order_id, product_id, node_id, sku, title, variant_label, hsn, unit, gst_rate, qty,
             unit_price_paise, taxable_paise, cgst_paise, sgst_paise, igst_paise, total_paise, position)
           values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18)`,
          [store.id, order.id, l.productId, l.nodeId, l.sku, l.title, l.variantLabel, l.hsn, l.unit, r.gstRate, l.qty,
            l.unitPricePaise, r.taxablePaise, r.cgstPaise, r.sgstPaise, r.igstPaise, r.totalPaise, i])
        if (l.nodeId) {
          await q.query('update product_nodes set stock = coalesce(stock, 0) - $3 where store_id = $1 and id = $2', [store.id, l.nodeId, l.qty])
          await q.query(`insert into inventory_movements (store_id, node_id, delta, reason, ref_type, ref_id) values ($1, $2, $3, 'order', 'order', $4)`,
            [store.id, l.nodeId, -l.qty, order.id])
        }
      }
      const [invoice] = await q.query<{ id: string; share_salt: string }>(
        `insert into invoices (store_id, order_id, invoice_no, fy, title, share_salt) values ($1, $2, $3, $4, $5, $6) returning id, share_salt`,
        [store.id, order.id, billNo, fy, title, randomToken(12)])
      await q.query(`insert into order_events (store_id, order_id, to_status, actor_type, actor_id) values ($1, $2, 'placed', 'customer', $3)`, [store.id, order.id, ctx.customerId])
      await q.query(
        `insert into ledger_entries (store_id, customer_id, kind, amount_paise, order_id, entry_date, note) values ($1, $2, 'invoice', $3, $4, $5, $6)`,
        [store.id, ctx.customerId, bill.totalPaise, order.id, now.toISOString().slice(0, 10), `Bill ${billNo}`])

      // Remember the buyer's details for next time.
      await q.query(
        `update customers set name = $3, company_name = $4, gstin = coalesce($5, gstin), email = coalesce(email, $6) where store_id = $1 and id = $2`,
        [store.id, ctx.customerId, input.buyer.contactName, input.buyer.companyName, input.buyer.gstin ?? null, input.buyer.email ?? null])
      await saveAddress(q, store.id, ctx.customerId, 'billing', input.buyer.billing)
      if (input.buyer.shipping) await saveAddress(q, store.id, ctx.customerId, 'shipping', input.buyer.shipping)
      await q.query('delete from carts where store_id = $1 and customer_id = $2', [store.id, ctx.customerId])

      return { orderId: order.id, orderNo: billNo, totalPaise: bill.totalPaise, repeated: false, invoiceId: invoice.id }
    })
  } catch (e) {
    // A double click that raced past the first check lands here.
    if (isUniqueViolation(e)) {
      const [again] = await db.query<any>('select id, order_no, total_paise, customer_id from orders where store_id = $1 and idempotency_key = $2', [store.id, input.idempotencyKey])
      if (again) return repeatOf(again, ctx.customerId)
    }
    throw e
  }
}

/** A repeated key returns the earlier order, but only to the customer who placed it. */
function repeatOf(o: { id: string; order_no: string; total_paise: number; customer_id: string }, customerId: string) {
  if (o.customer_id !== customerId) throw new ApiError(409, 'Please refresh the page and place the order again.', 'IDEMPOTENCY_CONFLICT')
  return { orderId: o.id, orderNo: o.order_no, totalPaise: Number(o.total_paise), repeated: true as const }
}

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

/** WhatsApp the bill to verified seller managers (+ the admin and the buyer, by setting). Runs after the response. */
export async function notifyNewOrder(db: Db, store: StoreRow, settings: StoreSettings, orderId: string) {
  const [o] = await db.query<any>('select order_no, total_paise, buyer_snapshot from orders where store_id = $1 and id = $2', [store.id, orderId])
  if (!o) return
  const link = await billShareUrl(db, store, orderId)
  const payload = { store: store.name, orderNo: o.order_no, total: formatINR(Number(o.total_paise)), buyer: o.buyer_snapshot.companyName, link }
  const to: Array<{ mobile: string; template: 'new_order_bill' | 'order_bill_customer'; key: string }> = []
  const managers = await db.query<{ id: string; mobile: string }>('select id, mobile from seller_managers where store_id = $1 and is_active and verified_at is not null', [store.id])
  for (const m of managers) to.push({ mobile: m.mobile, template: 'new_order_bill', key: `m:${m.id}` })
  if (settings.bill.sendToAdmin) {
    const [a] = await db.query<{ mobile: string | null }>('select mobile from platform_users where id = $1 and mobile_verified_at is not null', [store.admin_id])
    if (a?.mobile && !managers.some((m) => m.mobile === a.mobile)) to.push({ mobile: a.mobile, template: 'new_order_bill', key: 'admin' })
  }
  if (settings.bill.sendToCustomer && o.buyer_snapshot.mobile) to.push({ mobile: o.buyer_snapshot.mobile, template: 'order_bill_customer', key: 'buyer' })
  for (const t of to) {
    const id = await queueMessage(db, { storeId: store.id, channel: 'whatsapp', to: t.mobile, template: t.template, payload, idempotencyKey: `bill:${orderId}:${t.key}` })
    if (id) await deliver(db, id).catch(() => false)
  }
  if (managers.length) await db.query('update seller_managers set last_sent_at = now() where store_id = $1 and is_active and verified_at is not null', [store.id])
}

// ── Status changes ────────────────────────────────────────────────────────────
export async function changeOrderStatus(db: Db, storeId: string, orderId: string, to: OrderStatus, actor: { type: 'admin'; id: string }, note?: string) {
  await db.tx(async (q) => {
    const [o] = await q.query<{ status: OrderStatus; total_paise: number; customer_id: string; order_no: string }>(
      'select status, total_paise, customer_id, order_no from orders where store_id = $1 and id = $2 for update', [storeId, orderId])
    if (!o) throw new ApiError(404, 'Order not found')
    if (!ORDER_FLOW[o.status].includes(to)) throw new ApiError(409, `An order that is "${o.status}" can't become "${to}"`)
    await q.query('update orders set status = $3 where store_id = $1 and id = $2', [storeId, orderId, to])
    await q.query('insert into order_events (store_id, order_id, from_status, to_status, note, actor_type, actor_id) values ($1, $2, $3, $4, $5, $6, $7)',
      [storeId, orderId, o.status, to, note ?? null, actor.type, actor.id])
    if (to === 'cancelled' || to === 'returned') {
      const items = await q.query<{ node_id: string | null; qty: number }>('select node_id, qty from order_items where store_id = $1 and order_id = $2', [storeId, orderId])
      for (const it of items) if (it.node_id) {
        await q.query('update product_nodes set stock = coalesce(stock, 0) + $3 where store_id = $1 and id = $2', [storeId, it.node_id, it.qty])
        await q.query(`insert into inventory_movements (store_id, node_id, delta, reason, ref_type, ref_id, actor_id) values ($1, $2, $3, $4, 'order', $5, $6)`,
          [storeId, it.node_id, it.qty, to === 'cancelled' ? 'cancel' : 'return', orderId, actor.id])
      }
      // The bill is cancelled by a credit note; money already received becomes the customer's advance.
      await q.query(
        `insert into ledger_entries (store_id, customer_id, kind, amount_paise, order_id, entry_date, note, created_by) values ($1, $2, 'credit_note', $3, $4, current_date, $5, $6)`,
        [storeId, o.customer_id, -Number(o.total_paise), orderId, `${to === 'cancelled' ? 'Cancelled' : 'Returned'}: ${o.order_no}`, actor.id])
      await q.query('delete from payment_allocations where store_id = $1 and order_id = $2', [storeId, orderId])
      await q.query(`update orders set payment_status = 'unpaid' where store_id = $1 and id = $2`, [storeId, orderId])
    }
    await audit(q, { actorType: 'admin', actorId: actor.id, storeId, action: 'order.status', targetType: 'order', targetId: orderId, before: { status: o.status }, after: { status: to, note } })
  })
}

// ── Reads ────────────────────────────────────────────────────────────────────
export async function listOrders(q: Queryable, storeId: string, o: { status?: string; search?: string; customerId?: string; payment?: string; page?: number; pageSize?: number }) {
  const page = Math.max(1, o.page ?? 1)
  const size = Math.min(100, o.pageSize ?? 25)
  const params: unknown[] = [storeId]
  let where = 'o.store_id = $1'
  if (o.status === 'open') where += ` and o.status in ('placed', 'confirmed', 'packed', 'dispatched')`
  else if (o.status) { params.push(o.status); where += ` and o.status = $${params.length}` }
  if (o.payment) { params.push(o.payment); where += ` and o.payment_status = $${params.length} and o.status not in ('cancelled', 'returned')` }
  if (o.customerId) { params.push(o.customerId); where += ` and o.customer_id = $${params.length}` }
  if (o.search) {
    params.push(`%${o.search.toLowerCase()}%`)
    where += ` and (lower(o.order_no) like $${params.length} or lower(o.buyer_snapshot->>'companyName') like $${params.length} or coalesce(c.mobile, '') like $${params.length})`
  }
  const from = 'from orders o join customers c on c.store_id = o.store_id and c.id = o.customer_id'
  const [{ total }] = await q.query<{ total: number }>(`select count(*)::int as total ${from} where ${where}`, params)
  params.push(size, (page - 1) * size)
  const rows = await q.query<any>(
    `select o.id, o.order_no, o.status, o.payment_status, o.total_paise, o.placed_at, o.buyer_snapshot->>'companyName' as company,
       c.name as customer_name, c.mobile, o.customer_id,
       (select count(*)::int from order_items i where i.order_id = o.id) as items,
       coalesce((select sum(amount_paise) from payment_allocations a where a.order_id = o.id), 0)::bigint as paid_paise
     ${from} where ${where} order by o.placed_at desc limit $${params.length - 1} offset $${params.length}`, params)
  return { rows, total, page, pageSize: size }
}

export async function getOrder(q: Queryable, storeId: string, orderId: string) {
  const [order] = await q.query<any>('select * from orders where store_id = $1 and id = $2', [storeId, orderId])
  if (!order) return null
  const [items, events, [invoice], allocations] = await Promise.all([
    q.query<any>('select * from order_items where store_id = $1 and order_id = $2 order by position', [storeId, orderId]),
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
       (select count(*)::int from order_items i where i.order_id = o.id) as items,
       (select string_agg(title, ', ' order by position) from (select title, position from order_items i where i.order_id = o.id limit 3) t) as titles
     from orders o where o.store_id = $1 and o.customer_id = $2 order by o.placed_at desc limit 200`, [storeId, customerId])
}

/** Numbers for the admin dashboard. Days are counted in IST. */
export async function dashboardStats(q: Queryable, storeId: string) {
  const ist = `(placed_at at time zone 'Asia/Kolkata')::date`
  const today = `(now() at time zone 'Asia/Kolkata')::date`
  const live = `status not in ('cancelled', 'returned')`
  const [[k], days, top, lowStock, recent, [dues]] = await Promise.all([
    q.query<any>(
      `select
         coalesce(sum(total_paise) filter (where ${ist} = ${today} and ${live}), 0)::bigint as today_paise,
         count(*) filter (where ${ist} = ${today})::int as today_orders,
         coalesce(sum(total_paise) filter (where date_trunc('month', placed_at at time zone 'Asia/Kolkata') = date_trunc('month', now() at time zone 'Asia/Kolkata') and ${live}), 0)::bigint as month_paise,
         count(*) filter (where date_trunc('month', placed_at at time zone 'Asia/Kolkata') = date_trunc('month', now() at time zone 'Asia/Kolkata'))::int as month_orders,
         coalesce(sum(total_paise) filter (where ${live}), 0)::bigint as all_paise,
         count(*) filter (where status in ('placed', 'confirmed', 'packed'))::int as to_ship
       from orders where store_id = $1`, [storeId]),
    q.query<{ day: string; paise: number; orders: number }>(
      `select ${ist}::text as day, coalesce(sum(total_paise) filter (where ${live}), 0)::bigint as paise, count(*)::int as orders
       from orders where store_id = $1 and placed_at > now() - interval '31 days' group by 1 order by 1`, [storeId]),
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
      `select id, order_no, status, payment_status, total_paise, placed_at, buyer_snapshot->>'companyName' as company
       from orders where store_id = $1 order by placed_at desc limit 6`, [storeId]),
    q.query<any>(
      `select coalesce(sum(amount_paise), 0)::bigint as receivable_paise,
         coalesce(-sum(amount_paise) filter (where kind = 'payment' and date_trunc('month', entry_date) = date_trunc('month', (now() at time zone 'Asia/Kolkata')::date)), 0)::bigint as collected_month_paise
       from ledger_entries where store_id = $1`, [storeId]),
  ])
  const series: Array<{ day: string; paise: number; orders: number }> = []
  const byDay = new Map(days.map((d) => [d.day, d]))
  const now = new Date(Date.now() + 5.5 * 3600 * 1000)
  for (let i = 29; i >= 0; i--) {
    const d = new Date(now.getTime() - i * 86400 * 1000).toISOString().slice(0, 10)
    const hit = byDay.get(d)
    series.push({ day: d, paise: Number(hit?.paise ?? 0), orders: Number(hit?.orders ?? 0) })
  }
  const [[customers]] = await Promise.all([q.query<{ n: number }>('select count(*)::int as n from customers where store_id = $1', [storeId])])
  return { kpi: { ...k, ...dues, customers: customers.n }, series, top, lowStock, recent }
}
