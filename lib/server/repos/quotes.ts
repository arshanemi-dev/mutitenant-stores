import 'server-only'
import type { z } from 'zod'
import { ApiError } from '../api'
import { isUniqueViolation, type Db, type Queryable } from '../db'
import { randomToken } from '../security/crypto'
import { audit } from '../security/limits'
import { planUsage } from './subscriptions'
import { getAddresses, saveAddress, type CustomerRow } from './customers'
import type { Company, StoreRow, StoreSettings } from './stores'
import { billFor, notifyBill, notifyBuyerQuote, notifyTeam, priceCart, type CartItem, type PricedLine } from './orders'
import { formatOrderNo, invoiceSeq, priceQuote } from '@/lib/shared/quote'
import { financialYear, formatBillNo } from '@/lib/shared/billNumber'
import type { confirmOrderSchema, sellerQuoteSchema, startOrderSchema } from '@/lib/shared/schemas'

// Open orders (quotations) — plans/16-quotes-themes-inventory.md §2.
//   cart → startOpenOrder (pending) ⇄ buyer qty changes / seller price edits → confirmOpenOrder (placed)
//   → saveInvoice (bill). Every save bumps orders.version; a save with an old version is refused.

export type QuoteCtx = { store: StoreRow; settings: StoreSettings; company: Company }

const STALE = (who: 'seller' | 'buyer') => new ApiError(409,
  who === 'buyer' ? 'The seller just changed this order. Please check the new prices, then confirm.' : 'The buyer just changed this order. Reload to see the latest, then save again.', 'STALE')

function sellerSnapshot(ctx: QuoteCtx) {
  const { store, settings, company } = ctx
  const title = company.gstin ? settings.bill.title : settings.bill.title === 'Tax Invoice' ? 'Bill' : settings.bill.title
  // Bills carry no bank account or payment QR (owner's rule) — company details and terms only.
  return { storeName: store.name, logoUrl: settings.profile.logoUrl ?? null, ...company, gstCharged: !!company.gstin, bill: { title, priceMode: settings.bill.priceMode, terms: settings.bill.terms ?? null } }
}

/** Works out every line (line %, share of the order discount, GST) and the order totals, and saves them. */
export async function recalcOrder(q: Queryable, ctx: QuoteCtx, orderId: string, placeOfSupply?: string) {
  const [o] = await q.query<{ discount_kind: 'pct' | 'amount' | null; discount_value: number; place_of_supply: string }>(
    'select discount_kind, discount_value, place_of_supply from orders where store_id = $1 and id = $2', [ctx.store.id, orderId])
  const items = await q.query<{ id: string; qty: number; unit_price_paise: number; discount_pct: number; gst_rate: number }>(
    'select id, qty, unit_price_paise, discount_pct, gst_rate from order_items where store_id = $1 and order_id = $2 order by position, id', [ctx.store.id, orderId])
  const pos = placeOfSupply ?? o.place_of_supply
  const quote = priceQuote(items.map((i) => ({ unitPaise: Number(i.unit_price_paise), qty: i.qty, discountPct: Number(i.discount_pct) })), { kind: o.discount_kind, value: Number(o.discount_value) })
  const bill = billFor(items.map((i, k) => ({ unitPricePaise: Number(i.unit_price_paise), qty: i.qty, gstRate: Number(i.gst_rate), discountPaise: quote.lines[k].discountPaise })), ctx.settings, ctx.company, pos)
  for (const [k, i] of items.entries()) {
    const r = bill.lines[k]
    await q.query('update order_items set discount_paise = $2, taxable_paise = $3, cgst_paise = $4, sgst_paise = $5, igst_paise = $6, total_paise = $7 where id = $1',
      [i.id, quote.lines[k].discountPaise, r.taxablePaise, r.cgstPaise, r.sgstPaise, r.igstPaise, r.totalPaise])
  }
  await q.query(
    `update orders set items_total_paise = $3, discount_paise = $4, subtotal_paise = $5, cgst_paise = $6, sgst_paise = $7, igst_paise = $8,
       round_off_paise = $9, total_paise = $10, place_of_supply = $11, price_mode = $12 where store_id = $1 and id = $2`,
    [ctx.store.id, orderId, quote.itemsTotalPaise, quote.discountPaise, bill.subtotalPaise, bill.cgstPaise, bill.sgstPaise, bill.igstPaise,
      bill.roundOffPaise, bill.totalPaise, pos, ctx.settings.bill.priceMode])
  return { quote, bill, count: items.length }
}

async function catalogLines(q: Queryable, ctx: QuoteCtx, items: CartItem[], moq: boolean): Promise<PricedLine[]> {
  const usage = await planUsage(q, ctx.store.id)
  const lines = await priceCart(q, ctx.store.id, items, { limit: usage.limit, allowBackorder: true, moq })
  const bad = lines.filter((l) => l.problem)
  if (bad.length) {
    throw new ApiError(409, `${bad[0].title}${bad[0].variantLabel ? ` (${bad[0].variantLabel})` : ''}: ${bad[0].problem}`, 'CART_PROBLEM',
      Object.fromEntries(bad.map((l) => [`${l.productId}:${l.nodeId ?? ''}`, l.problem!])))
  }
  return lines
}

async function insertLine(q: Queryable, storeId: string, orderId: string, l: PricedLine, position: number, price?: { unitPricePaise: number; discountPct: number }) {
  const [row] = await q.query<{ id: string }>(
    `insert into order_items (store_id, order_id, product_id, node_id, sku, title, variant_label, hsn, unit, gst_rate, qty, unit_price_paise, list_price_paise,
       discount_pct, image_url, taxable_paise, cgst_paise, sgst_paise, igst_paise, total_paise, position)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, 0, 0, 0, 0, 0, $16) returning id`,
    [storeId, orderId, l.productId, l.nodeId, l.sku, l.title, l.variantLabel, l.hsn, l.unit, l.gstRate, l.qty,
      price?.unitPricePaise ?? l.unitPricePaise, l.unitPricePaise, price?.discountPct ?? 0, l.image, position])
  return row.id
}

/** Adds products to an open order (more of a product already in it just raises its quantity). */
async function addToOrder(q: Queryable, ctx: QuoteCtx, orderId: string, items: CartItem[], mode: 'add' | 'set') {
  const fresh: CartItem[] = []
  for (const it of items) {
    const [line] = await q.query<{ id: string; qty: number }>(
      'select id, qty from order_items where store_id = $1 and order_id = $2 and product_id = $3 and node_id is not distinct from $4', [ctx.store.id, orderId, it.productId, it.nodeId])
    if (line) {
      const qty = mode === 'add' ? line.qty + it.qty : it.qty
      if (qty <= 0) await q.query('delete from order_items where id = $1', [line.id])
      else await q.query('update order_items set qty = $2 where id = $1', [line.id, Math.min(100000, qty)])
    } else if (it.qty > 0) fresh.push(it)
  }
  if (!fresh.length) return
  const [{ next }] = await q.query<{ next: number }>('select coalesce(max(position) + 1, 0)::int as next from order_items where store_id = $1 and order_id = $2', [ctx.store.id, orderId])
  const lines = await catalogLines(q, ctx, fresh, false)
  for (const [k, l] of lines.entries()) await insertLine(q, ctx.store.id, orderId, l, next + k)
}

// ── Buyer ─────────────────────────────────────────────────────────────────────
export type OpenOrderSummary = {
  id: string; orderNo: string; version: number; totalPaise: number; discountPaise: number
  lines: Array<{ itemId: string; productId: string; nodeId: string | null; qty: number; title: string; variant: string | null; image: string | null; slug: string | null
    unitPricePaise: number; discountPct: number; totalPaise: number }>
}

export async function openOrderSummary(q: Queryable, storeId: string, customerId: string): Promise<OpenOrderSummary | null> {
  const [o] = await q.query<any>(`select id, order_no, version, total_paise, discount_paise from orders where store_id = $1 and customer_id = $2 and status = 'pending'`, [storeId, customerId])
  if (!o) return null
  const items = await q.query<any>(
    `select i.id, i.product_id, i.node_id, i.qty, i.title, i.variant_label, i.image_url, i.unit_price_paise, i.discount_pct, i.total_paise, p.slug
     from order_items i left join products p on p.id = i.product_id where i.store_id = $1 and i.order_id = $2 order by i.position, i.title`, [storeId, o.id])
  return {
    id: o.id, orderNo: o.order_no, version: o.version, totalPaise: Number(o.total_paise), discountPaise: Number(o.discount_paise),
    lines: items.map((i) => ({ itemId: i.id, productId: i.product_id, nodeId: i.node_id, qty: i.qty, title: i.title, variant: i.variant_label, image: i.image_url, slug: i.slug,
      unitPricePaise: Number(i.unit_price_paise), discountPct: Number(i.discount_pct), totalPaise: Number(i.total_paise) })),
  }
}

type StartInput = z.infer<typeof startOrderSchema>

/** The buyer's cart becomes their open order (or is added to the one they already have). */
export async function startOpenOrder(db: Db, ctx: QuoteCtx, customer: CustomerRow, input: StartInput) {
  await catalogLines(db, ctx, input.items, true) // availability and minimum order, before anything is written
  for (let attempt = 0; ; attempt++) {
    try {
      const r = await db.tx(async (q) => {
        const [again] = await q.query<{ id: string; order_no: string; customer_id: string }>('select id, order_no, customer_id from orders where store_id = $1 and idempotency_key = $2', [ctx.store.id, input.idempotencyKey])
        if (again) {
          if (again.customer_id !== customer.id) throw new ApiError(409, 'Please refresh the page and try again.', 'IDEMPOTENCY_CONFLICT')
          return { orderId: again.id, orderNo: again.order_no, created: false }
        }
        const [open] = await q.query<{ id: string; order_no: string }>(`select id, order_no from orders where store_id = $1 and customer_id = $2 and status = 'pending' for update`, [ctx.store.id, customer.id])
        if (open) {
          await addToOrder(q, ctx, open.id, input.items, 'add')
          await recalcOrder(q, ctx, open.id)
          await q.query('update orders set version = version + 1 where id = $1', [open.id])
          return { orderId: open.id, orderNo: open.order_no, created: false }
        }
        const [{ last_seq }] = await q.query<{ last_seq: number }>(
          `insert into order_counters (store_id, last_seq) values ($1, 1) on conflict (store_id) do update set last_seq = order_counters.last_seq + 1 returning last_seq`, [ctx.store.id])
        const orderNo = formatOrderNo(last_seq)
        const addr = await getAddresses(q, ctx.store.id, customer.id)
        const pos = (addr.shipping ?? addr.billing)?.stateCode ?? ctx.company.stateCode
        const buyer = { companyName: customer.company_name ?? '', contactName: customer.name ?? '', gstin: customer.gstin, email: customer.email, mobile: customer.mobile, billing: addr.billing, shipping: addr.shipping ?? addr.billing, sameAsBilling: !addr.shipping }
        const [order] = await q.query<{ id: string }>(
          `insert into orders (store_id, order_no, customer_id, status, idempotency_key, seller_snapshot, buyer_snapshot, place_of_supply, price_mode, share_salt,
             subtotal_paise, cgst_paise, sgst_paise, igst_paise, round_off_paise, total_paise)
           values ($1, $2, $3, 'pending', $4, $5::jsonb, $6::jsonb, $7, $8, $9, 0, 0, 0, 0, 0, 0) returning id`,
          [ctx.store.id, orderNo, customer.id, input.idempotencyKey, JSON.stringify(sellerSnapshot(ctx)), JSON.stringify(buyer), pos, ctx.settings.bill.priceMode, randomToken(12)])
        const lines = await catalogLines(q, ctx, input.items, false)
        for (const [k, l] of lines.entries()) await insertLine(q, ctx.store.id, order.id, l, k)
        await recalcOrder(q, ctx, order.id)
        await q.query(`insert into order_events (store_id, order_id, to_status, note, actor_type, actor_id) values ($1, $2, 'pending', 'Shared by the buyer', 'customer', $3)`, [ctx.store.id, order.id, customer.id])
        return { orderId: order.id, orderNo, created: true }
      })
      if (r.created) await notifyTeam(db, ctx.store, r.orderId, 'quote_new').catch((e) => console.error('[notify] quote_new', e))
      return r
    } catch (e) {
      // Two quick taps can race on "one open order per buyer"; the second simply joins the first.
      if (attempt === 0 && isUniqueViolation(e)) continue
      throw e
    }
  }
}

/** Buyer adds, changes or removes one product of their open order (from the catalog or the order page). */
export async function changeOpenOrderItem(db: Db, ctx: QuoteCtx, customer: CustomerRow, item: CartItem, mode: 'add' | 'set') {
  return db.tx(async (q) => {
    const [open] = await q.query<{ id: string }>(`select id from orders where store_id = $1 and customer_id = $2 and status = 'pending' for update`, [ctx.store.id, customer.id])
    if (!open) throw new ApiError(404, 'You have no open order now.', 'NO_OPEN_ORDER')
    await addToOrder(q, ctx, open.id, [item], mode)
    const { count } = await recalcOrder(q, ctx, open.id)
    if (count === 0) {
      // Nothing left: the open order is closed, the next "add to cart" starts a fresh cart.
      await q.query(`update orders set status = 'cancelled', version = version + 1 where id = $1`, [open.id])
      await q.query(`insert into order_events (store_id, order_id, from_status, to_status, note, actor_type, actor_id) values ($1, $2, 'pending', 'cancelled', 'Emptied by the buyer', 'customer', $3)`, [ctx.store.id, open.id, customer.id])
      return null
    }
    await q.query('update orders set version = version + 1 where id = $1', [open.id])
    return openOrderSummary(q, ctx.store.id, customer.id)
  })
}

type ConfirmInput = z.infer<typeof confirmOrderSchema>

/** The buyer confirms their open order. Stock goes down now; the seller makes the bill next. */
export async function confirmOpenOrder(db: Db, ctx: QuoteCtx, customer: CustomerRow, orderId: string, input: ConfirmInput) {
  const r = await db.tx(async (q) => {
    const [o] = await q.query<{ status: string; version: number; order_no: string }>(
      'select status, version, order_no from orders where store_id = $1 and id = $2 and customer_id = $3 for update', [ctx.store.id, orderId, customer.id])
    if (!o) throw new ApiError(404, 'Order not found')
    if (o.status !== 'pending') throw new ApiError(409, 'This order is already confirmed.', 'NOT_OPEN')
    if (o.version !== input.version) throw STALE('buyer')
    const shipping = input.buyer.shipping ?? input.buyer.billing
    const { count, bill } = await recalcOrder(q, ctx, orderId, shipping.stateCode)
    if (!count) throw new ApiError(400, 'Your order has no products.')

    // Stock: lock what we sell in a fixed order, check, then take it.
    const items = await q.query<{ product_id: string; node_id: string | null; qty: number; title: string; variant_label: string | null }>(
      'select product_id, node_id, qty, title, variant_label from order_items where store_id = $1 and order_id = $2', [ctx.store.id, orderId])
    const nodeIds = [...new Set(items.map((i) => i.node_id).filter(Boolean))].sort() as string[]
    const simpleIds = [...new Set(items.filter((i) => !i.node_id).map((i) => i.product_id))].sort()
    const nodeStock = new Map((nodeIds.length ? await q.query<{ id: string; stock: number | null }>('select id, stock from product_nodes where store_id = $1 and id = any($2::uuid[]) order by id for update', [ctx.store.id, `{${nodeIds.join(',')}}`]) : []).map((n) => [n.id, n.stock]))
    const productStock = new Map((simpleIds.length ? await q.query<{ id: string; stock: number | null }>('select id, stock from products where store_id = $1 and id = any($2::uuid[]) order by id for update', [ctx.store.id, `{${simpleIds.join(',')}}`]) : []).map((p) => [p.id, p.stock]))
    const stockOf = (i: { product_id: string; node_id: string | null }) => (i.node_id ? nodeStock.get(i.node_id) : productStock.get(i.product_id)) ?? null
    if (!ctx.settings.checkout.allowBackorder) {
      const short = items.filter((i) => { const s = stockOf(i); return s !== null && s !== undefined && Number(s) < i.qty })
      if (short.length) {
        const s = short[0]
        throw new ApiError(409, `${s.title}${s.variant_label ? ` (${s.variant_label})` : ''}: only ${Math.max(0, Number(stockOf(s)))} in stock. Lower the quantity or ask the seller.`, 'STOCK')
      }
    }
    for (const i of items) {
      if (stockOf(i) === null) continue // not tracked
      const [row] = i.node_id
        ? await q.query<{ stock: number }>('update product_nodes set stock = stock - $3 where store_id = $1 and id = $2 returning stock', [ctx.store.id, i.node_id, i.qty])
        : await q.query<{ stock: number }>('update products set stock = stock - $3 where store_id = $1 and id = $2 returning stock', [ctx.store.id, i.product_id, i.qty])
      await q.query(`insert into inventory_movements (store_id, product_id, node_id, delta, reason, ref_type, ref_id, stock_after) values ($1, $2, $3, $4, 'order', 'order', $5, $6)`,
        [ctx.store.id, i.product_id, i.node_id, -i.qty, orderId, row.stock])
    }

    const buyer = { ...input.buyer, shipping, sameAsBilling: !input.buyer.shipping, mobile: customer.mobile }
    await q.query(
      `update orders set status = 'placed', placed_at = now(), confirmed_at = now(), version = version + 1, notes = $3, buyer_snapshot = $4::jsonb, seller_snapshot = $5::jsonb
       where store_id = $1 and id = $2`,
      [ctx.store.id, orderId, input.notes ?? null, JSON.stringify(buyer), JSON.stringify(sellerSnapshot(ctx))])
    await q.query(`insert into order_events (store_id, order_id, from_status, to_status, note, actor_type, actor_id) values ($1, $2, 'pending', 'placed', $3, 'customer', $4)`,
      [ctx.store.id, orderId, input.notes ?? null, customer.id])
    // Remember the buyer's details, so next time "Confirm" needs no form.
    await q.query(`update customers set name = $3, company_name = $4, gstin = coalesce($5, gstin), email = coalesce(email, $6) where store_id = $1 and id = $2`,
      [ctx.store.id, customer.id, input.buyer.contactName, input.buyer.companyName, input.buyer.gstin ?? null, input.buyer.email ?? null])
    await saveAddress(q, ctx.store.id, customer.id, 'billing', input.buyer.billing)
    if (input.buyer.shipping) await saveAddress(q, ctx.store.id, customer.id, 'shipping', input.buyer.shipping)
    return { orderNo: o.order_no, totalPaise: bill.totalPaise }
  })
  await notifyTeam(db, ctx.store, orderId, 'order_confirmed').catch((e) => console.error('[notify] order_confirmed', e))
  return r
}

// ── Seller ────────────────────────────────────────────────────────────────────
type SellerInput = z.infer<typeof sellerQuoteSchema>

/** The seller's changes to an open order: quantities, rates, % per line, added/removed products, order discount. */
export async function sellerSaveQuote(db: Db, ctx: QuoteCtx, orderId: string, actorId: string, input: SellerInput) {
  const seen = new Set<string>()
  for (const l of input.lines) {
    const key = `${l.productId}:${l.nodeId ?? ''}`
    if (seen.has(key)) throw new ApiError(400, 'A product is listed twice. Change its quantity instead.')
    seen.add(key)
  }
  const kind = input.discount.kind === 'none' || input.discount.value <= 0 ? null : input.discount.kind
  if (kind === 'pct' && input.discount.value > 100) throw new ApiError(400, 'A discount can’t be more than 100%', 'discount', { 'discount.value': 'At most 100%' })
  const r = await db.tx(async (q) => {
    const [o] = await q.query<{ status: string; version: number }>('select status, version from orders where store_id = $1 and id = $2 for update', [ctx.store.id, orderId])
    if (!o) throw new ApiError(404, 'Order not found')
    if (o.status !== 'pending') throw new ApiError(409, 'Only an open order can be changed. Reopen it first.', 'NOT_OPEN')
    if (o.version !== input.version) throw STALE('seller')
    const existing = new Set((await q.query<{ id: string }>('select id from order_items where store_id = $1 and order_id = $2', [ctx.store.id, orderId])).map((r) => r.id))
    const keep = input.lines.filter((l) => l.id).map((l) => l.id!)
    if (keep.some((id) => !existing.has(id))) throw STALE('seller')
    const drop = [...existing].filter((id) => !keep.includes(id))
    if (drop.length) await q.query('delete from order_items where store_id = $1 and id = any($2::uuid[])', [ctx.store.id, `{${drop.join(',')}}`])
    const added = input.lines.filter((l) => !l.id)
    const catalog = added.length ? await catalogLines(q, ctx, added.map((l) => ({ productId: l.productId, nodeId: l.nodeId, qty: l.qty })), false) : []
    for (const [pos, l] of input.lines.entries()) {
      if (l.id) {
        await q.query('update order_items set qty = $3, unit_price_paise = $4, discount_pct = $5, position = $6 where store_id = $1 and id = $2',
          [ctx.store.id, l.id, l.qty, l.unitPricePaise, l.discountPct, pos])
      } else {
        const c = catalog[added.indexOf(l)]
        await insertLine(q, ctx.store.id, orderId, { ...c, qty: l.qty }, pos, { unitPricePaise: l.unitPricePaise, discountPct: l.discountPct })
      }
    }
    if (kind === 'amount') {
      const pre = priceQuote(input.lines.map((l) => ({ unitPaise: l.unitPricePaise, qty: l.qty, discountPct: l.discountPct })), { kind: null, value: 0 })
      if (input.discount.value > pre.netPaise) throw new ApiError(400, 'The order discount is more than the order value', 'discount', { 'discount.value': 'Too big' })
    }
    await q.query('update orders set discount_kind = $3, discount_value = $4, seller_note = $5 where store_id = $1 and id = $2',
      [ctx.store.id, orderId, kind, kind ? input.discount.value : 0, input.sellerNote ?? null])
    const { bill } = await recalcOrder(q, ctx, orderId)
    const [{ version }] = await q.query<{ version: number }>('update orders set version = version + 1 where id = $1 returning version', [orderId])
    await q.query(`insert into order_events (store_id, order_id, from_status, to_status, note, actor_type, actor_id) values ($1, $2, 'pending', 'pending', 'Prices updated by the seller', 'admin', $3)`, [ctx.store.id, orderId, actorId])
    await audit(q, { actorType: 'admin', actorId, storeId: ctx.store.id, action: 'order.quote', targetType: 'order', targetId: orderId, after: { lines: input.lines.length, discount: input.discount, total: bill.totalPaise } })
    return { version, totalPaise: bill.totalPaise }
  })
  await notifyBuyerQuote(db, ctx.store, orderId).catch((e) => console.error('[notify] quote_to_buyer', e))
  return r
}

/** Next invoice number for this financial year: the last saved one + 1 (skipping any already used). */
export async function suggestInvoiceNo(q: Queryable, storeId: string, prefix: string, at = new Date()) {
  const fy = financialYear(at)
  const [c] = await q.query<{ last_seq: number }>('select last_seq from invoice_counters where store_id = $1 and fy = $2', [storeId, fy])
  for (let seq = (c?.last_seq ?? 0) + 1; seq < (c?.last_seq ?? 0) + 200; seq++) {
    const no = formatBillNo(prefix, fy, seq)
    const [used] = await q.query('select 1 from invoices where store_id = $1 and invoice_no = $2', [storeId, no])
    if (!used) return no
  }
  return formatBillNo(prefix, fy, (c?.last_seq ?? 0) + 200)
}

/** Saves (or corrects) the invoice number of a confirmed order. The first save makes the bill and the money owed. */
export async function saveInvoice(db: Db, ctx: QuoteCtx, orderId: string, actorId: string, invoiceNo?: string) {
  let r: { invoiceNo: string; created: boolean }
  try {
    r = await db.tx(async (q) => {
      const [o] = await q.query<{ status: string; customer_id: string; total_paise: number; order_no: string }>(
        'select status, customer_id, total_paise, order_no from orders where store_id = $1 and id = $2 for update', [ctx.store.id, orderId])
      if (!o) throw new ApiError(404, 'Order not found')
      if (o.status === 'pending') throw new ApiError(409, 'The buyer has not confirmed this order yet.', 'NOT_CONFIRMED')
      if (o.status === 'cancelled' || o.status === 'returned') throw new ApiError(409, 'This order is cancelled.')
      const fy = financialYear(new Date())
      await q.query('insert into invoice_counters (store_id, fy, last_seq) values ($1, $2, 0) on conflict (store_id, fy) do nothing', [ctx.store.id, fy])
      const [c] = await q.query<{ last_seq: number }>('select last_seq from invoice_counters where store_id = $1 and fy = $2 for update', [ctx.store.id, fy])
      const no = (invoiceNo ?? (await suggestInvoiceNo(q, ctx.store.id, ctx.settings.bill.prefix))).trim().toUpperCase()
      const [inv] = await q.query<{ id: string; invoice_no: string }>('select id, invoice_no from invoices where store_id = $1 and order_id = $2', [ctx.store.id, orderId])
      if (inv) {
        if (inv.invoice_no === no) return { invoiceNo: no, created: false }
        await q.query('update invoices set invoice_no = $2 where id = $1', [inv.id, no])
        await audit(q, { actorType: 'admin', actorId, storeId: ctx.store.id, action: 'invoice.renumber', targetType: 'order', targetId: orderId, before: { invoiceNo: inv.invoice_no }, after: { invoiceNo: no } })
      } else {
        const title = ctx.company.gstin ? ctx.settings.bill.title : ctx.settings.bill.title === 'Tax Invoice' ? 'Bill' : ctx.settings.bill.title
        await q.query('insert into invoices (store_id, order_id, invoice_no, fy, title, share_salt) values ($1, $2, $3, $4, $5, $6)', [ctx.store.id, orderId, no, fy, title, randomToken(12)])
        await q.query(
          `insert into ledger_entries (store_id, customer_id, kind, amount_paise, order_id, entry_date, note, created_by) values ($1, $2, 'invoice', $3, $4, current_date, $5, $6)`,
          [ctx.store.id, o.customer_id, Number(o.total_paise), orderId, `Invoice for ${o.order_no}`, actorId])
        await q.query(`insert into order_events (store_id, order_id, from_status, to_status, note, actor_type, actor_id) values ($1, $2, $3, $3, $4, 'admin', $5)`,
          [ctx.store.id, orderId, o.status, `Bill ${no} made`, actorId])
        await audit(q, { actorType: 'admin', actorId, storeId: ctx.store.id, action: 'invoice.create', targetType: 'order', targetId: orderId, after: { invoiceNo: no } })
      }
      const seq = invoiceSeq(no, ctx.settings.bill.prefix, fy)
      if (seq && seq > c.last_seq) await q.query('update invoice_counters set last_seq = $3 where store_id = $1 and fy = $2', [ctx.store.id, fy, seq])
      return { invoiceNo: no, created: !inv }
    })
  } catch (e) {
    if (isUniqueViolation(e)) throw new ApiError(409, 'This invoice number is already used for another bill.', 'INVOICE_TAKEN', { invoiceNo: 'Already used' })
    throw e
  }
  if (r.created) await notifyBill(db, ctx.store, ctx.settings, orderId).catch((e) => console.error('[notify] bill', e))
  return r
}
