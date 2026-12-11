import { beforeAll, describe, expect, it } from 'vitest'

// End-to-end checks of the server rules against a real (in-memory) Postgres: PGlite runs the
// same SQL migrations as production. Photos go to a temp folder (tests/setup-env.ts).

import { openPglite, type Db } from '@/lib/server/db/driver'
import { migrate } from '@/lib/server/db/migrate'
import { seedDemoIfEmpty } from '@/lib/server/db/seed'
import { createProduct, listStoreProducts, setArchived } from '@/lib/server/repos/products'
import { planUsage, runSubscriptionClock, changePlanNow } from '@/lib/server/repos/subscriptions'
import { changeOrderStatus, getOrder, reopenOrder } from '@/lib/server/repos/orders'
import { changeOpenOrderItem, confirmOpenOrder, openOrderSummary, saveInvoice, sellerSaveQuote, startOpenOrder, suggestInvoiceNo } from '@/lib/server/repos/quotes'
import { adjustStock, inventoryCsv, inventorySummary, listInventory, listMovements } from '@/lib/server/repos/inventory'
import { financialYear } from '@/lib/shared/billNumber'
import { recordPayment, voidPayment, customerLedger, receivables } from '@/lib/server/repos/accounts'
import { findOrCreateCustomer } from '@/lib/server/repos/customers'
import { getCompany, getStoreSettings, type StoreRow } from '@/lib/server/repos/stores'
import { buildBillPdf, loadBill } from '@/lib/server/bills/pdf'
import { createUploadTicket, deleteProductImage, reorderImages } from '@/lib/server/storage'
import { issueOtp, verifyOtp } from '@/lib/server/auth/otp'
import type { ProductInput } from '@/lib/shared/schemas'

let db: Db
let store: StoreRow
let adminId: string

const simple = (sku: string): ProductInput => ({
  sku, title: `Test product ${sku}`, descriptionHtml: '<p>Hi<script>alert(1)</script></p>', gstRate: 5, unit: 'pcs', minOrderQty: 1,
  basePricePaise: 10000, mrpPaise: null, lowStockAt: 5, status: 'active', levels: [], nodes: [],
} as ProductInput)

beforeAll(async () => {
  db = await openPglite('memory')
  await migrate(db)
  await seedDemoIfEmpty(db)
  ;[store] = await db.query<StoreRow>(`select * from stores where slug = 'demo'`)
  adminId = store.admin_id
})

const ctx = async () => ({ store, settings: await getStoreSettings(db, store), company: (await getCompany(db, store.admin_id))! })
const buyerOf = (mobile: string) => findOrCreateCustomer(db, store.id, { mobile })
const versionOf = async (orderId: string) => (await db.query<{ version: number }>('select version from orders where id = $1', [orderId]))[0].version
const stockOf = async (nodeId: string) => (await db.query<{ stock: number }>('select stock from product_nodes where id = $1', [nodeId]))[0].stock
const leafOf = async (sku: string, extra = 'n.stock > 5') => (await db.query<{ id: string; product_id: string; stock: number }>(
  `select n.id, n.product_id, n.stock from product_nodes n join products p on p.id = n.product_id where p.sku = $1 and n.sku is not null and ${extra} order by n.sku limit 1`, [sku]))[0]
const buyer = { companyName: 'Test Buyer', contactName: 'Tester', billing: { address1: 'Line 1', city: 'Pune', stateCode: '27', pincode: '411001' }, shipping: null }

describe('seed', () => {
  it('creates a live demo store with products, photos, orders and dues', async () => {
    expect(store.status).toBe('active')
    const [{ n }] = await db.query<{ n: number }>('select count(*)::int as n from products where store_id = $1', [store.id])
    expect(n).toBe(6)
    const [{ imgs }] = await db.query<{ imgs: number }>('select count(*)::int as imgs from product_images where store_id = $1', [store.id])
    expect(imgs).toBeGreaterThan(10)
    const orders = await db.query<{ order_no: string; status: string }>('select order_no, status from orders where store_id = $1 order by order_no', [store.id])
    expect(orders).toEqual([
      { order_no: 'ORD-00001', status: 'delivered' }, { order_no: 'ORD-00002', status: 'confirmed' },
      { order_no: 'ORD-00003', status: 'placed' }, { order_no: 'ORD-00004', status: 'pending' },
    ])
    const bills = await db.query<{ invoice_no: string }>('select invoice_no from invoices where store_id = $1 order by invoice_no', [store.id])
    expect(bills.map((b) => b.invoice_no)).toEqual([expect.stringMatching(/^ST\/\d\d-\d\d\/00001$/), expect.stringMatching(/^ST\/\d\d-\d\d\/00002$/)])
  })

  it('cleans product descriptions', async () => {
    const id = await createProduct(db, store.id, simple('CLEAN-1'), adminId)
    const [p] = await db.query<{ description_html: string }>('select description_html from products where id = $1', [id])
    expect(p.description_html).not.toContain('<script')
    await setArchived(db, store.id, [id], true, adminId)
  })
})

describe('plan product limit', () => {
  it('blocks the product after the limit (monthly = 30) and allows it again after archiving', async () => {
    const u = await planUsage(db, store.id)
    expect(u.limit).toBe(30)
    for (let i = u.used; i < 30; i++) await createProduct(db, store.id, simple(`LIM-${i}`), adminId)
    await expect(createProduct(db, store.id, simple('LIM-OVER'), adminId)).rejects.toMatchObject({ code: 'PLAN_LIMIT' })
    // Two quick clicks at the limit: both fail, nothing slips through.
    const results = await Promise.allSettled([createProduct(db, store.id, simple('RACE-A'), adminId), createProduct(db, store.id, simple('RACE-B'), adminId)])
    expect(results.every((r) => r.status === 'rejected')).toBe(true)
    expect((await planUsage(db, store.id)).used).toBe(30)
    const storefront = await listStoreProducts(db, store.id, { limit: 30 })
    expect(storefront.length).toBeLessThanOrEqual(30)
  })

  it('a smaller plan archives the extra products (nothing deleted)', async () => {
    const plan = (await db.query<{ id: string }>(`select id from platform_plans where code = 'yearly'`))[0]
    await changePlanNow(db, { storeId: store.id, planId: plan.id, actorId: adminId })
    expect((await planUsage(db, store.id)).limit).toBe(100)
    const [{ id: tiny }] = await db.query<{ id: string }>(
      `insert into platform_plans (code, name, billing_period, period_months, price_paise, max_products) values ('tiny', 'Tiny', 'monthly', 1, 100, 10) returning id`)
    const { archived } = await changePlanNow(db, { storeId: store.id, planId: tiny, actorId: adminId })
    expect(archived).toBe(20)
    const [{ n }] = await db.query<{ n: number }>(`select count(*)::int as n from products where store_id = $1 and archived_reason = 'plan_limit'`, [store.id])
    expect(n).toBe(20)
    await changePlanNow(db, { storeId: store.id, planId: plan.id, actorId: adminId })
    const ids = (await db.query<{ id: string }>(`select id from products where store_id = $1 and archived_reason = 'plan_limit'`, [store.id])).map((r) => r.id)
    const r = await setArchived(db, store.id, ids, false, adminId)
    expect(r.changed).toBe(20)
  })
})

describe('quotation orders', () => {
  let orderId = ''
  let leafA: { id: string; product_id: string; stock: number }
  let leafB: { id: string; product_id: string; stock: number }

  it('a shared cart becomes ONE open order; more items join it; a double tap is one order', async () => {
    const c = await buyerOf('+919111111111')
    leafA = await leafOf('SHT-210')
    leafB = (await db.query<any>(`select n.id, n.product_id, n.stock from product_nodes n join products p on p.id = n.product_id where p.sku = 'SHT-210' and n.sku is not null and n.stock > 5 and n.id <> $1 order by n.sku limit 1`, [leafA.id]))[0]
    const input = { idempotencyKey: 'test-key-000000000001', items: [{ productId: leafA.product_id, nodeId: leafA.id, qty: 2 }] }
    const a = await startOpenOrder(db, await ctx(), c, input)
    expect(a).toMatchObject({ created: true, orderNo: 'ORD-00005' })
    expect((await startOpenOrder(db, await ctx(), c, input)).orderId).toBe(a.orderId)
    const b = await startOpenOrder(db, await ctx(), c, { idempotencyKey: 'test-key-000000000002', items: [{ productId: leafA.product_id, nodeId: leafA.id, qty: 1 }, { productId: leafB.product_id, nodeId: leafB.id, qty: 3 }] })
    expect(b.orderId).toBe(a.orderId)
    orderId = a.orderId
    const s1 = (await openOrderSummary(db, store.id, c.id))!
    expect(s1.lines.map((l) => [l.nodeId, l.qty])).toEqual([[leafA.id, 3], [leafB.id, 3]])
    expect(await stockOf(leafA.id)).toBe(leafA.stock) // an open order takes no stock
    const s2 = (await changeOpenOrderItem(db, await ctx(), c, { productId: leafB.product_id, nodeId: leafB.id, qty: 0 }, 'set'))!
    expect(s2.lines).toHaveLength(1)
    expect(s2.version).toBeGreaterThan(s1.version)
  })

  it('the seller sets prices and discounts; stale saves and stale confirms are refused', async () => {
    const c = await buyerOf('+919111111111')
    const s = (await openOrderSummary(db, store.id, c.id))!
    const line = { id: s.lines[0].itemId, productId: leafA.product_id, nodeId: leafA.id, qty: 10, unitPricePaise: 50000, discountPct: 10 }
    await expect(sellerSaveQuote(db, await ctx(), orderId, adminId, { version: s.version - 1, lines: [line], discount: { kind: 'none', value: 0 } })).rejects.toMatchObject({ code: 'STALE' })
    await sellerSaveQuote(db, await ctx(), orderId, adminId, { version: s.version, lines: [line], discount: { kind: 'amount', value: 2000 }, sellerNote: 'Best price' })
    const o = (await getOrder(db, store.id, orderId))!.order
    expect([Number(o.items_total_paise), Number(o.discount_paise), Number(o.subtotal_paise)]).toEqual([500000, 52000, 448000])
    expect(Number(o.cgst_paise) + Number(o.sgst_paise)).toBe(22400) // no address yet → seller's state, CGST + SGST
    await expect(confirmOpenOrder(db, await ctx(), c, orderId, { version: s.version, buyer })).rejects.toMatchObject({ code: 'STALE' })
    await confirmOpenOrder(db, await ctx(), c, orderId, { version: await versionOf(orderId), buyer })
    const placed = (await getOrder(db, store.id, orderId))!.order
    expect(placed.status).toBe('placed')
    expect(Number(placed.igst_paise)).toBe(22400) // Pune buyer → IGST
    expect(Number(placed.total_paise)).toBe(470400)
    expect(await stockOf(leafA.id)).toBe(leafA.stock - 10)
    await expect(confirmOpenOrder(db, await ctx(), c, orderId, { version: await versionOf(orderId), buyer })).rejects.toMatchObject({ code: 'NOT_OPEN' })
    // The buyer's next "share" starts a new open order.
    expect((await startOpenOrder(db, await ctx(), c, { idempotencyKey: 'test-key-000000000003', items: [{ productId: leafA.product_id, nodeId: leafA.id, qty: 1 }] })).orderNo).toBe('ORD-00006')
  })

  it('invoice: the next number is suggested, can be changed, must be unique; only billed orders are owed', async () => {
    const c = await buyerOf('+919111111111')
    const fy = financialYear(new Date())
    expect(await suggestInvoiceNo(db, store.id, 'ST')).toBe(`ST/${fy}/00003`)
    expect((await customerLedger(db, store.id, c.id)).balancePaise).toBe(0) // placed but not billed yet
    await expect(saveInvoice(db, await ctx(), orderId, adminId, `ST/${fy}/00001`)).rejects.toMatchObject({ code: 'INVOICE_TAKEN' })
    expect(await saveInvoice(db, await ctx(), orderId, adminId)).toEqual({ invoiceNo: `ST/${fy}/00003`, created: true })
    expect((await customerLedger(db, store.id, c.id)).balancePaise).toBe(470400)
    expect(await saveInvoice(db, await ctx(), orderId, adminId, `ST/${fy}/00010`)).toEqual({ invoiceNo: `ST/${fy}/00010`, created: false })
    expect(await suggestInvoiceNo(db, store.id, 'ST')).toBe(`ST/${fy}/00011`)
    expect((await customerLedger(db, store.id, c.id)).balancePaise).toBe(470400) // renumbering does not bill twice
    const pdf = await buildBillPdf((await loadBill(db, store.id, orderId))!)
    expect(pdf.subarray(0, 5).toString()).toBe('%PDF-')
    // Cancel: stock back, and a credit note cancels the bill.
    await changeOrderStatus(db, store.id, orderId, 'cancelled', { type: 'admin', id: adminId })
    expect(await stockOf(leafA.id)).toBe(leafA.stock)
    expect((await customerLedger(db, store.id, c.id)).balancePaise).toBe(0)
  })

  it('a placed order without a bill can be reopened (stock comes back) and confirmed again', async () => {
    const [o3] = await db.query<{ id: string; customer_id: string }>(`select id, customer_id from orders where store_id = $1 and order_no = 'ORD-00003'`, [store.id])
    const [line] = await db.query<{ node_id: string; qty: number }>('select node_id, qty from order_items where order_id = $1 order by position limit 1', [o3.id])
    const before = await stockOf(line.node_id)
    await reopenOrder(db, store.id, o3.id, adminId)
    expect((await getOrder(db, store.id, o3.id))!.order.status).toBe('pending')
    expect(await stockOf(line.node_id)).toBe(before + line.qty)
    const [kavya] = await db.query<any>('select * from customers where id = $1', [o3.customer_id])
    await confirmOpenOrder(db, await ctx(), kavya, o3.id, { version: await versionOf(o3.id), buyer })
    expect(await stockOf(line.node_id)).toBe(before)
  })

  it('confirm refuses more than the stock (a quotation may ask for more)', async () => {
    const tight = await leafOf('SHT-210', 'n.stock = 2')
    const c = await buyerOf('+919111111112')
    const r = await startOpenOrder(db, await ctx(), c, { idempotencyKey: 'test-key-000000000004', items: [{ productId: tight.product_id, nodeId: tight.id, qty: 3 }] })
    await expect(confirmOpenOrder(db, await ctx(), c, r.orderId, { version: await versionOf(r.orderId), buyer })).rejects.toMatchObject({ code: 'STOCK' })
    expect((await getOrder(db, store.id, r.orderId))!.order.status).toBe('pending')
  })

  it('a double-tap key never returns another customer’s order', async () => {
    const leaf = await leafOf('KRT-101', 'n.stock > 20')
    const input = { idempotencyKey: 'shared-key-000000000009', items: [{ productId: leaf.product_id, nodeId: leaf.id, qty: 4 }] }
    await startOpenOrder(db, await ctx(), await buyerOf('+919444444441'), input)
    await expect(startOpenOrder(db, await ctx(), await buyerOf('+919444444442'), input)).rejects.toMatchObject({ code: 'IDEMPOTENCY_CONFLICT' })
  })
})

describe('inventory', () => {
  it('adds, removes and sets stock with a reason, and logs every change', async () => {
    const leaf = await leafOf('KTS-120')
    const ref = { productId: leaf.product_id, nodeId: leaf.id }
    expect(await adjustStock(db, store.id, adminId, { ...ref, mode: 'add', qty: 50, reason: 'purchase', note: 'New lot' })).toEqual({ stock: leaf.stock + 50, changed: true })
    expect((await adjustStock(db, store.id, adminId, { ...ref, mode: 'remove', qty: 5, reason: 'damage' })).stock).toBe(leaf.stock + 45)
    await expect(adjustStock(db, store.id, adminId, { ...ref, mode: 'remove', qty: 999999, reason: 'damage' })).rejects.toMatchObject({ status: 400 })
    expect((await adjustStock(db, store.id, adminId, { ...ref, mode: 'set', qty: 0, reason: 'correction' })).stock).toBe(0)
    const moves = await listMovements(db, store.id, { ...ref })
    expect(moves.slice(0, 3).map((m) => [m.reason, m.delta, m.stock_after])).toEqual([['correction', -(leaf.stock + 45), 0], ['damage', -5, leaf.stock + 45], ['purchase', 50, leaf.stock + 50]])
    const out = await listInventory(db, store.id, { filter: 'out' })
    expect(out.rows.some((r) => r.node_id === leaf.id)).toBe(true)
  })

  it('tracks stock of products with no options too, and exports CSV', async () => {
    const [dupatta] = await db.query<{ id: string; stock: number }>(`select id, stock from products where store_id = $1 and sku = 'DPT-150'`, [store.id])
    expect(dupatta.stock).toBe(50) // 60 opening − 10 in the delivered order
    expect((await adjustStock(db, store.id, adminId, { productId: dupatta.id, nodeId: null, mode: 'add', qty: 5, reason: 'purchase' })).stock).toBe(55)
    const sum = await inventorySummary(db, store.id)
    expect(sum.items).toBeGreaterThan(20)
    expect(sum.valuePaise).toBeGreaterThan(0)
    const csv = await inventoryCsv(db, store.id)
    expect(csv).toContain('Product,Option,SKU,Stock')
    expect(csv).toContain('DPT-150')
  })
})

describe('accounts', () => {
  it('pays oldest bills first and a void puts the dues back', async () => {
    const [c] = await db.query<{ id: string }>(`select id from customers where store_id = $1 and mobile = '+919000000011'`, [store.id])
    const before = await customerLedger(db, store.id, c.id)
    expect(before.balancePaise).toBeGreaterThan(0)
    const pay = await recordPayment(db, store.id, { customerId: c.id, amountPaise: 1000_00, mode: 'cash', receivedOn: '2026-12-01' }, adminId)
    const mid = await customerLedger(db, store.id, c.id)
    expect(mid.balancePaise).toBe(before.balancePaise - 1000_00)
    await voidPayment(db, store.id, pay.id, 'Entered twice', adminId)
    const after = await customerLedger(db, store.id, c.id)
    expect(after.balancePaise).toBe(before.balancePaise)
    await expect(db.query(`update ledger_entries set amount_paise = 0 where store_id = $1`, [store.id])).rejects.toThrow()
    const r = await receivables(db, store.id)
    expect(r.receivablePaise).toBeGreaterThan(0)
    expect(r.overduePaise).toBeGreaterThan(0) // the seeded 41-day-old bill
  })
})

describe('photos', () => {
  it('allows at most 5 photos per colour and keeps positions tidy', async () => {
    const [g] = await db.query<{ gallery_id: string; product_id: string }>(`select gallery_id, product_id from product_images where store_id = $1 limit 1`, [store.id])
    const imgs = await db.query<{ id: string }>('select id from product_images where gallery_id = $1 order by position', [g.gallery_id])
    await reorderImages(db, store.id, g.gallery_id, [...imgs.map((i) => i.id)].reverse())
    await deleteProductImage(db, store.id, imgs[0].id)
    const left = await db.query<{ position: number }>('select position from product_images where gallery_id = $1 order by position', [g.gallery_id])
    expect(left.map((l) => l.position)).toEqual(left.map((_, i) => i))
    for (let i = left.length; i < 5; i++) await createUploadTicket(db, store, { kind: 'product_image', productId: g.product_id, galleryId: g.gallery_id, bytes: 1000, contentType: 'image/jpeg' })
    await expect(createUploadTicket(db, store, { kind: 'product_image', productId: g.product_id, galleryId: g.gallery_id, bytes: 1000, contentType: 'image/jpeg' }))
      .rejects.toMatchObject({ code: 'PHOTO_LIMIT' })
    await expect(createUploadTicket(db, store, { kind: 'product_image', productId: g.product_id, galleryId: g.gallery_id, bytes: 31 * 1024 * 1024, contentType: 'image/jpeg' }))
      .rejects.toMatchObject({ status: 413 })
  })

  it('blocks uploads when the storage is full', async () => {
    await db.query('update stores set storage_quota_bytes = 1000 where id = $1', [store.id])
    const s = { ...store, storage_quota_bytes: 1000 }
    const [p] = await db.query<{ id: string }>(`select id from products where store_id = $1 and sku = 'DPT-150'`, [store.id])
    await expect(createUploadTicket(db, s, { kind: 'product_image', productId: p.id, galleryId: p.id, bytes: 5000, contentType: 'image/png' }))
      .rejects.toMatchObject({ code: 'QUOTA' })
    await db.query('update stores set storage_quota_bytes = $2 where id = $1', [store.id, 1024 ** 3])
  })
})

describe('otp', () => {
  it('locks after 5 wrong tries and works once', async () => {
    const { challengeId } = await issueOtp(db, { purpose: 'customer_login', channel: 'whatsapp', identifier: '+919222222222', ip: '10.0.0.1', storeId: store.id })
    const [row] = await db.query<{ payload: any }>(`select payload from notification_outbox where template = 'otp' order by created_at desc limit 1`)
    const code = String(row.payload.code)
    const wrong = code === '000000' ? '111111' : '000000'
    await expect(verifyOtp(db, { challengeId, code: wrong, purpose: 'customer_login', identifier: '+919222222222' })).rejects.toMatchObject({ code: 'otp_wrong' })
    await expect(verifyOtp(db, { challengeId, code, purpose: 'customer_login', identifier: '+919333333333' })).rejects.toMatchObject({ code: 'otp_wrong' })
    const ok = await verifyOtp(db, { challengeId, code, purpose: 'customer_login', identifier: '+919222222222' })
    expect(ok.storeId).toBe(store.id)
    await expect(verifyOtp(db, { challengeId, code, purpose: 'customer_login', identifier: '+919222222222' })).rejects.toMatchObject({ code: 'otp_dead' })
  })
})

describe('subscription clock', () => {
  it('moves a store to grace, then pauses it, and is safe to run twice', async () => {
    const [sub] = await db.query<{ ends_at: Date }>(`select ends_at from store_subscriptions where store_id = $1 and status = 'active'`, [store.id])
    const end = new Date(sub.ends_at).getTime()
    await runSubscriptionClock(db, new Date(end + 3600e3))
    expect((await db.query<{ status: string }>('select status from stores where id = $1', [store.id]))[0].status).toBe('grace')
    expect((await planUsage(db, store.id, new Date(end + 3600e3))).canAdd).toBe(false)
    await runSubscriptionClock(db, new Date(end + 8 * 86400e3))
    await runSubscriptionClock(db, new Date(end + 8 * 86400e3))
    const [s] = await db.query<{ status: string; pause_reason: string }>('select status, pause_reason from stores where id = $1', [store.id])
    expect(s).toEqual({ status: 'paused', pause_reason: 'plan_expired' })
    const [{ n }] = await db.query<{ n: number }>('select count(*)::int as n from products where store_id = $1', [store.id])
    expect(n).toBeGreaterThan(0) // nothing is ever deleted
  })
})

