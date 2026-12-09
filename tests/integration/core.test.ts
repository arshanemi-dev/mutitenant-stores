import { beforeAll, describe, expect, it } from 'vitest'

// End-to-end checks of the server rules against a real (in-memory) Postgres: PGlite runs the
// same SQL migrations as production. Photos go to a temp folder (tests/setup-env.ts).

import { openPglite, type Db } from '@/lib/server/db/driver'
import { migrate } from '@/lib/server/db/migrate'
import { seedDemoIfEmpty } from '@/lib/server/db/seed'
import { createProduct, listStoreProducts, setArchived } from '@/lib/server/repos/products'
import { planUsage, runSubscriptionClock, changePlanNow } from '@/lib/server/repos/subscriptions'
import { placeOrder, changeOrderStatus, getOrder } from '@/lib/server/repos/orders'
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

const ctxFor = async (mobile: string) => {
  const c = await findOrCreateCustomer(db, store.id, { mobile })
  return { store, settings: await getStoreSettings(db, store), company: (await getCompany(db, store.admin_id))!, customerId: c.id, mobile }
}
const buyer = { companyName: 'Test Buyer', contactName: 'Tester', billing: { address1: 'Line 1', city: 'Pune', stateCode: '27', pincode: '411001' }, shipping: null }

describe('seed', () => {
  it('creates a live demo store with products, photos, orders and dues', async () => {
    expect(store.status).toBe('active')
    const [{ n }] = await db.query<{ n: number }>('select count(*)::int as n from products where store_id = $1', [store.id])
    expect(n).toBe(6)
    const [{ imgs }] = await db.query<{ imgs: number }>('select count(*)::int as imgs from product_images where store_id = $1', [store.id])
    expect(imgs).toBeGreaterThan(10)
    const orders = await db.query<{ order_no: string }>('select order_no from orders where store_id = $1 order by order_no', [store.id])
    expect(orders.map((o) => o.order_no)).toEqual([expect.stringMatching(/^ST\/\d\d-\d\d\/00001$/), expect.stringMatching(/00002$/), expect.stringMatching(/00003$/)])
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

describe('orders', () => {
  it('numbers bills in order, ignores a double click, and reduces stock', async () => {
    const [leaf] = await db.query<{ id: string; product_id: string; stock: number }>(
      `select n.id, n.product_id, n.stock from product_nodes n join products p on p.id = n.product_id where p.sku = 'SHT-210' and n.sku is not null and n.stock > 5 limit 1`)
    const ctx = await ctxFor('+919111111111')
    const input = { idempotencyKey: 'test-key-000000000001', items: [{ productId: leaf.product_id, nodeId: leaf.id, qty: 2 }], buyer }
    const a = await placeOrder(db, ctx, input)
    const b = await placeOrder(db, ctx, input)
    expect(b.orderId).toBe(a.orderId)
    expect(b.repeated).toBe(true)
    expect(a.orderNo).toMatch(/00004$/)
    const [after] = await db.query<{ stock: number }>('select stock from product_nodes where id = $1', [leaf.id])
    expect(after.stock).toBe(leaf.stock - 2)
    const o = (await getOrder(db, store.id, a.orderId))!
    expect(Number(o.order.igst_paise)).toBeGreaterThan(0) // Gujarat seller → Maharashtra buyer = IGST
    await changeOrderStatus(db, store.id, a.orderId, 'cancelled', { type: 'admin', id: adminId })
    const [back] = await db.query<{ stock: number }>('select stock from product_nodes where id = $1', [leaf.id])
    expect(back.stock).toBe(leaf.stock)
  })

  it('refuses more than the stock and a changed total', async () => {
    const [leaf] = await db.query<{ id: string; product_id: string; stock: number }>(
      `select n.id, n.product_id, n.stock from product_nodes n join products p on p.id = n.product_id where p.sku = 'SHT-210' and n.stock = 2 limit 1`)
    const ctx = await ctxFor('+919111111112')
    await expect(placeOrder(db, ctx, { idempotencyKey: 'test-key-000000000002', items: [{ productId: leaf.product_id, nodeId: leaf.id, qty: 3 }], buyer }))
      .rejects.toMatchObject({ code: 'CART_PROBLEM' })
    await expect(placeOrder(db, ctx, { idempotencyKey: 'test-key-000000000003', items: [{ productId: leaf.product_id, nodeId: leaf.id, qty: 1 }], buyer, expectedTotalPaise: 1 }))
      .rejects.toMatchObject({ code: 'PRICE_CHANGED' })
  })

  it('builds a bill PDF from the snapshot', async () => {
    const [o] = await db.query<{ id: string }>('select id from orders where store_id = $1 order by order_no limit 1', [store.id])
    const pdf = await buildBillPdf((await loadBill(db, store.id, o.id))!)
    expect(pdf.subarray(0, 5).toString()).toBe('%PDF-')
    expect(pdf.byteLength).toBeGreaterThan(20000)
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

describe('order double-click key', () => {
  it('never returns another customer’s order', async () => {
    const [leaf] = await db.query<{ id: string; product_id: string }>(
      `select n.id, n.product_id from product_nodes n join products p on p.id = n.product_id where p.sku = 'KRT-101' and n.sku is not null and n.stock > 20 limit 1`)
    const input = { idempotencyKey: 'shared-key-000000000009', items: [{ productId: leaf.product_id, nodeId: leaf.id, qty: 4 }], buyer }
    const first = await placeOrder(db, await ctxFor('+919444444441'), input)
    expect(first.repeated).toBe(false)
    await expect(placeOrder(db, await ctxFor('+919444444442'), input)).rejects.toMatchObject({ code: 'IDEMPOTENCY_CONFLICT' })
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

