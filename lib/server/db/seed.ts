import 'server-only'
import sharp from 'sharp'
import type { Db } from './driver'
import { hashPassword } from '../repos/users'
import { createStore } from '../repos/platform'
import { createProduct } from '../repos/products'
import { findOrCreateCustomer } from '../repos/customers'
import { changeOrderStatus } from '../repos/orders'
import { confirmOpenOrder, openOrderSummary, saveInvoice, sellerSaveQuote, startOpenOrder } from '../repos/quotes'
import { recordPayment } from '../repos/accounts'
import { getCompany, getStoreSettings, type StoreRow } from '../repos/stores'
import { saveProductImage } from '../storage'
import { r2Configured } from '../storage/providers'
import { gstinCheckChar } from '@/lib/shared/gstin'
import { autoSku } from '@/lib/shared/priceTree'
import type { ProductInput } from '@/lib/shared/schemas'

// Demo data (SEED_DEMO=true): one live store with products, photos, buyers, orders, bills and dues.
// Runs while the store "demo" is missing, so it is safe on every start. It works on an empty
// database (local PGlite) and on a real one that already has the start data
// (db/supabase/02_start_data.sql): your master admin and plans are reused, never doubled.
//   Master admin: yours if there is one, else master@demo.local / Master@12345
//   Store admin:  admin@demo.local / Admin@12345   → store "demo" at http://demo.localhost:3030
// All demo mobiles are +91 90000000xx: their codes and messages stay in the dev inbox (lib/shared/demo.ts).

const withCheck = (first14: string) => first14 + gstinCheckChar(first14)
const rupees = (r: number) => Math.round(r * 100)

export async function seedDemoIfEmpty(db: Db) {
  const [demo] = await db.query(`select 1 from stores where lower(slug) = 'demo'`)
  if (demo) return
  console.info('[seed] creating demo data…')

  const [existingMaster] = await db.query<{ id: string }>(
    `select id from platform_users where role = 'master_admin' and status = 'active' order by created_at limit 1`)
  const master = existingMaster ?? await findOrCreateUser(db, {
    role: 'master_admin', name: 'Platform Owner', email: 'master@demo.local', mobile: '+919000000001', password: 'Master@12345' })

  const plans = [
    ['monthly', 'Monthly', 'monthly', 1, 999, 30, ['30 products live', 'Bills on WhatsApp', 'Customer dues and accounts']],
    ['quarterly', 'Quarterly', 'quarterly', 3, 2499, 50, ['50 products live', 'Bills on WhatsApp', 'Save 17% vs monthly']],
    ['yearly', 'Yearly', 'yearly', 12, 8999, 100, ['100 products live', 'Bills on WhatsApp', 'Best value: save 25%']],
  ] as const
  const planIds: Record<string, string> = {}
  for (const [i, [code, name, period, months, price, max, features]] of plans.entries()) {
    const [have] = await db.query<{ id: string }>('select id from platform_plans where lower(code) = $1', [code])
    const [p] = have ? [have] : await db.query<{ id: string }>(
      `insert into platform_plans (code, name, billing_period, period_months, price_paise, max_products, features, sort_order)
       values ($1, $2, $3, $4, $5, $6, $7::text[], $8) returning id`,
      [code, name, period, months, rupees(price), max, `{${features.map((f) => `"${f}"`).join(',')}}`, i])
    planIds[code] = p.id
  }
  await db.query(`insert into platform_settings (key, value) values ('grace_days', '7'), ('reminder_days', '[7, 3, 1]') on conflict (key) do nothing`)

  const admin = await findOrCreateUser(db, {
    role: 'admin', name: 'Rakesh Shah', email: 'admin@demo.local', mobile: '+919000000002', password: 'Admin@12345', createdBy: master.id })
  await db.query(
    `insert into admin_profiles (user_id, company_name, gstin, pan, address1, address2, city, state_code, pincode, business_mobile, business_email)
     values ($1, 'Shree Textiles Pvt Ltd', $2, 'AABCS1234F', '12, Textile Market, Ring Road', 'Near Sahara Darwaja', 'Surat', '24', '395002', '+919000000002', 'accounts@shreetextiles.example')
     on conflict (user_id) do nothing`,
    [admin.id, withCheck('24AABCS1234F1Z')])

  // On a real database the demo photos go to Cloudflare R2 (when set up), so they also show on a host
  // with no lasting disk such as Vercel. The local test database keeps them on this computer.
  const storageMode = db.kind === 'postgres' && r2Configured() ? 'r2' : 'supabase'
  const { id: storeId } = await createStore(db, {
    adminId: admin.id, name: 'Shree Textiles', slug: 'demo', planId: planIds.monthly, startDate: new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10),
    payment: { kind: 'paid', mode: 'upi', reference: 'UPI-DEMO-001' }, storageMode, storageQuotaGb: 1, layout: 'classic',
  }, master.id)

  await db.query(
    `update store_settings set profile = $2::jsonb, theme = $3::jsonb, bill_settings = $4::jsonb where store_id = $1`,
    [storeId,
      JSON.stringify({
        displayName: 'Shree Textiles', tagline: 'Wholesale kurtis, shirts & sarees since 1998',
        about: 'We make and supply ready-made garments to boutiques and retailers across India. Order online any time: your bill comes to WhatsApp at once, and we dispatch within 48 hours.',
        bannerTitle: 'New festive collection is here', bannerText: 'Fresh colours in cotton, linen and silk. Wholesale prices, GST bills, fast dispatch.',
        contactWhatsapp: '+919000000002', contactEmail: 'orders@shreetextiles.example',
      }),
      JSON.stringify({ preset: 'clean', mode: 'light', primary: '#4F46E5', accent: '#F59E0B', font: 'jakarta', fontScale: 1, radius: 'soft' }),
      JSON.stringify({
        title: 'Tax Invoice', prefix: 'ST', priceMode: 'exclusive', roundOff: true,
        terms: '1. Goods once sold will not be taken back without approval.\n2. Payment within 30 days of the bill date.\n3. Subject to Surat jurisdiction.',
        sendToCustomer: true, sendToAdmin: true,
      })])
  await db.query(`insert into seller_managers (store_id, name, mobile, verified_at, consent_at) values ($1, 'Dispatch desk', '+919000000003', now(), now())`, [storeId])

  const [store] = await db.query<StoreRow>('select * from stores where id = $1', [storeId])

  // ── Products ──
  type Seed = { sku: string; title: string; price: number; mrp?: number; gst: 0 | 5 | 12 | 18 | 28; hsn: string; desc: string; colors: Array<[string, string, number?]>; sizes?: Array<[string, number?]>; unit?: string; moq?: number }
  const catalog: Seed[] = [
    { sku: 'KRT-101', title: 'Cotton Printed A-Line Kurti', price: 450, mrp: 899, gst: 5, hsn: '6204', moq: 4,
      desc: '<p>Soft 60s cambric cotton with hand-block style print. Breathable, colour-fast and easy to wash.</p><ul><li>Length: 44 inches</li><li>3/4 sleeves, round neck</li><li>Packed in sets by size</li></ul>',
      colors: [['Indigo', '#3F51B5'], ['Maroon', '#8E2443'], ['Mustard', '#C9971C']], sizes: [['S'], ['M'], ['L'], ['XL'], ['XXL', 480]] },
    { sku: 'SHT-210', title: 'Linen Blend Casual Shirt', price: 699, mrp: 1299, gst: 5, hsn: '6205',
      desc: '<p>Linen-cotton blend shirt with a relaxed fit. Ideal for summer collections.</p><ul><li>Full sleeves, button-down collar</li><li>Coconut buttons</li></ul>',
      colors: [['White', '#E9E7DF'], ['Sky Blue', '#7FB3D5'], ['Olive', '#6B7B3A', 749]], sizes: [['M'], ['L'], ['XL'], ['XXL', 749]] },
    { sku: 'SAR-330', title: 'Banarasi Art Silk Saree', price: 2499, mrp: 4499, gst: 5, hsn: '5407',
      desc: '<p>Rich zari weave on art silk with a contrast pallu. Comes with an unstitched blouse piece.</p><ul><li>Saree length: 5.5 m + 0.8 m blouse</li><li>Dry clean only</li></ul>',
      colors: [['Ruby Red', '#9B111E'], ['Emerald', '#046307', 2699], ['Royal Blue', '#2643A6']] },
    { sku: 'PLZ-140', title: 'Rayon Palazzo Pants', price: 350, mrp: 699, gst: 5, hsn: '6204', moq: 6,
      desc: '<p>Flowy rayon palazzos with an elastic waist. A best seller with kurtis.</p>',
      colors: [['Black', '#1F2937'], ['Beige', '#CDBE9A']], sizes: [['Free Size']] },
    { sku: 'KTS-120', title: 'Kids Cotton T-Shirt (Pack of 3)', price: 399, gst: 5, hsn: '6109',
      desc: '<p>Bio-washed cotton tees for kids, three colours in each pack.</p>',
      colors: [['Assorted', '#8B95A7']], sizes: [['2-3 Y'], ['4-5 Y'], ['6-7 Y', 429], ['8-9 Y', 449]] },
    { sku: 'DPT-150', title: 'Chiffon Dupatta', price: 199, mrp: 399, gst: 5, hsn: '6214', unit: 'pcs',
      desc: '<p>Lightweight chiffon dupatta with a lace border. Assorted colours.</p>', colors: [] },
  ]
  const productIds: Record<string, { id: string; leaves: string[] }> = {}
  for (const [pi, c] of catalog.entries()) {
    const levels: ProductInput['levels'] = c.colors.length ? [{ name: 'Color', kind: 'color' }, ...(c.sizes ? [{ name: 'Size', kind: 'size' as const }] : [])] : []
    const nodes: ProductInput['nodes'] = []
    const leaves: string[] = []
    c.colors.forEach(([value, hex, price], i) => {
      const id = crypto.randomUUID()
      const isLeaf = !c.sizes
      nodes.push({ id, parentId: null, depth: 1, value, colorHex: hex, pricePaise: price ? rupees(price) : null, isActive: true, position: i,
        sku: isLeaf ? autoSku(c.sku, [value]) : null, stock: isLeaf ? 12 + ((pi + i) * 7) % 20 : null })
      if (isLeaf) leaves.push(id)
      c.sizes?.forEach(([size, sp], j) => {
        const sid = crypto.randomUUID()
        nodes.push({ id: sid, parentId: id, depth: 2, value: size, colorHex: null, pricePaise: sp ? rupees(sp) : null, isActive: true, position: j,
          sku: autoSku(c.sku, [value, size]), stock: (pi === 1 && i === 2 && j === 0) ? 2 : 20 + ((pi * 3 + i * 5 + j * 11) % 60) })
        leaves.push(sid)
      })
    })
    const id = await createProduct(db, storeId, {
      sku: c.sku, title: c.title, descriptionHtml: c.desc, gstRate: c.gst, hsn: c.hsn, unit: c.unit ?? 'pcs', minOrderQty: c.moq ?? 1,
      basePricePaise: rupees(c.price), mrpPaise: c.mrp ? rupees(c.mrp) : null, lowStockAt: 5, status: 'active', levels, nodes,
      stock: levels.length ? null : 60,
    }, admin.id)
    productIds[c.sku] = { id, leaves }
    const galleries = c.colors.length ? nodes.filter((n) => n.depth === 1).map((n) => ({ id: n.id, hex: n.colorHex!, name: n.value })) : [{ id, hex: '#C084FC', name: c.title }]
    for (const g of galleries) {
      for (const shot of [0, 1]) {
        await saveProductImage(db, store, { productId: id, galleryId: g.id, input: await placeholder(c.title, g.name, g.hex, shot), alt: `${c.title} – ${g.name}` })
      }
    }
  }

  // ── Customers and orders through the quotation flow (plans/16) ──
  const settings = await getStoreSettings(db, store)
  const company = (await getCompany(db, admin.id))!
  const ctx = { store, settings, company }
  const kavya = await findOrCreateCustomer(db, storeId, { mobile: '+919000000011' })
  const trendz = await findOrCreateCustomer(db, storeId, { mobile: '+919000000012' })
  const riya = await findOrCreateCustomer(db, storeId, { mobile: '+919000000013' })
  const kavyaBuyer = { companyName: 'Kavya Fashion House', contactName: 'Kavya Patel', gstin: withCheck('24AAKFK5678L1Z'), email: 'kavya@example.com',
    billing: { address1: '201, Shivalik Plaza', address2: 'Ambawadi', city: 'Ahmedabad', stateCode: '24', pincode: '380015' }, shipping: null }
  const trendzBuyer = { companyName: 'Trendz Boutique', contactName: 'Arjun Rao', gstin: undefined, email: undefined,
    billing: { address1: 'Shop 7, Linking Road', address2: 'Bandra West', city: 'Mumbai', stateCode: '27', pincode: '400050' }, shipping: null }
  const k = productIds['KRT-101'], s = productIds['SHT-210'], sr = productIds['SAR-330'], d = productIds['DPT-150'], pz = productIds['PLZ-140']
  const versionOf = async (orderId: string) => (await db.query<{ version: number }>('select version from orders where id = $1', [orderId]))[0].version
  /** The seller gives a % off the first line and a ₹ discount on the whole order. */
  const sellerPrices = async (orderId: string, customerId: string, firstPct: number, orderOffRupees: number, note?: string) => {
    const o = (await openOrderSummary(db, storeId, customerId))!
    await sellerSaveQuote(db, ctx, orderId, admin.id, {
      version: o.version, sellerNote: note,
      lines: o.lines.map((l, i) => ({ id: l.itemId, productId: l.productId, nodeId: l.nodeId, qty: l.qty, unitPricePaise: l.unitPricePaise, discountPct: i === 0 ? firstPct : 0 })),
      discount: orderOffRupees ? { kind: 'amount', value: rupees(orderOffRupees) } : { kind: 'none', value: 0 },
    })
  }

  // 1. Kavya: quotation → seller discount → confirmed → bill → delivered (41 days ago, so dues ageing has data)
  const o1 = await startOpenOrder(db, ctx, kavya, { idempotencyKey: 'seed-order-0001-abcdef',
    items: [{ productId: k.id, nodeId: k.leaves[1], qty: 4 }, { productId: k.id, nodeId: k.leaves[2], qty: 4 }, { productId: d.id, nodeId: null, qty: 10 }] })
  await sellerPrices(o1.orderId, kavya.id, 5, 100, 'Festival price. Dispatch within 2 days of confirmation.')
  await confirmOpenOrder(db, ctx, kavya, o1.orderId, { version: await versionOf(o1.orderId), buyer: kavyaBuyer, notes: 'Please pack sizes separately.' })
  await saveInvoice(db, ctx, o1.orderId, admin.id)
  await db.query(`update orders set placed_at = now() - interval '41 days', confirmed_at = now() - interval '41 days' where id = $1`, [o1.orderId])
  for (const st of ['confirmed', 'packed', 'dispatched', 'delivered'] as const) await changeOrderStatus(db, storeId, o1.orderId, st, { type: 'admin', id: admin.id })

  // 2. Trendz (Maharashtra → IGST): confirmed at catalog prices, billed, seller confirmed it
  const o2 = await startOpenOrder(db, ctx, trendz, { idempotencyKey: 'seed-order-0002-abcdef',
    items: [{ productId: s.id, nodeId: s.leaves[0], qty: 3 }, { productId: sr.id, nodeId: sr.leaves[1], qty: 2 }] })
  await confirmOpenOrder(db, ctx, trendz, o2.orderId, { version: await versionOf(o2.orderId), buyer: trendzBuyer })
  await saveInvoice(db, ctx, o2.orderId, admin.id)
  await changeOrderStatus(db, storeId, o2.orderId, 'confirmed', { type: 'admin', id: admin.id })

  // 3. Kavya again: confirmed by the buyer, waiting for the seller's bill ("To bill")
  const o3 = await startOpenOrder(db, ctx, kavya, { idempotencyKey: 'seed-order-0003-abcdef',
    items: [{ productId: sr.id, nodeId: sr.leaves[0], qty: 1 }, { productId: k.id, nodeId: k.leaves[6], qty: 5 }] })
  await confirmOpenOrder(db, ctx, kavya, o3.orderId, { version: await versionOf(o3.orderId), buyer: kavyaBuyer })

  // 4. Riya: an open quotation the seller has priced, waiting for the buyer to confirm
  const o4 = await startOpenOrder(db, ctx, riya, { idempotencyKey: 'seed-order-0004-abcdef',
    items: [{ productId: pz.id, nodeId: pz.leaves[0], qty: 12 }, { productId: k.id, nodeId: k.leaves[10], qty: 6 }] })
  await sellerPrices(o4.orderId, riya.id, 10, 0, 'Prices valid for 7 days.')

  await recordPayment(db, storeId, { customerId: kavya.id, amountPaise: rupees(3000), mode: 'upi', reference: 'UTR 4021 7781', receivedOn: new Date().toISOString().slice(0, 10) }, admin.id)
  await db.query(`update notification_outbox set status = 'sent' where status = 'queued' and store_id = $1`, [storeId])
  console.info(`[seed] done. Master: ${existingMaster ? 'your own master admin' : 'master@demo.local / Master@12345'} · Admin: admin@demo.local / Admin@12345 · Store: http://demo.localhost:3030`)
}

/** A demo login by email: the one already there (an earlier, stopped run), or a new one. */
async function findOrCreateUser(db: Db, u: { role: 'master_admin' | 'admin'; name: string; email: string; mobile: string; password: string; createdBy?: string }) {
  const [have] = await db.query<{ id: string }>('select id from platform_users where lower(email) = $1', [u.email])
  if (have) return have
  const [row] = await db.query<{ id: string }>(
    `insert into platform_users (role, name, email, mobile, password_hash, status, email_verified_at, mobile_verified_at, created_by)
     values ($1, $2, $3, $4, $5, 'active', now(), now(), $6) returning id`,
    [u.role, u.name, u.email, u.mobile, await hashPassword(u.password), u.createdBy ?? null])
  return row
}

/** A clean product-style placeholder photo (no external images needed). */
async function placeholder(title: string, color: string, hex: string, shot: number) {
  const W = 1200, H = 1500
  const light = shot === 0 ? '#F8FAFC' : '#F1F5F9'
  const esc = (s: string) => s.replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[ch]!)
  const shape = shot === 0
    ? `<path d="M420 330 L520 280 Q600 330 680 280 L780 330 L900 470 L820 540 L770 480 L780 1180 Q600 1220 420 1180 L430 480 L380 540 L300 470 Z" fill="${hex}"/>
       <path d="M520 280 Q600 360 680 280" fill="none" stroke="rgba(255,255,255,.55)" stroke-width="10"/>
       <g fill="rgba(255,255,255,.18)">${Array.from({ length: 18 }, (_, i) => `<circle cx="${470 + (i % 6) * 55}" cy="${560 + Math.floor(i / 6) * 160}" r="16"/>`).join('')}</g>`
    : `<rect x="330" y="300" width="540" height="900" rx="40" fill="${hex}"/>
       <rect x="330" y="300" width="540" height="900" rx="40" fill="url(#sheen)"/>
       <g stroke="rgba(255,255,255,.25)" stroke-width="6">${Array.from({ length: 9 }, (_, i) => `<line x1="330" y1="${380 + i * 95}" x2="870" y2="${380 + i * 95}"/>`).join('')}</g>`
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
    <defs><linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${light}"/><stop offset="1" stop-color="#E2E8F0"/></linearGradient>
      <linearGradient id="sheen" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="rgba(255,255,255,0)"/><stop offset=".5" stop-color="rgba(255,255,255,.22)"/><stop offset="1" stop-color="rgba(255,255,255,0)"/></linearGradient></defs>
    <rect width="${W}" height="${H}" fill="url(#bg)"/>
    <ellipse cx="600" cy="1250" rx="330" ry="40" fill="rgba(15,23,42,.08)"/>
    ${shape}
    <text x="600" y="1360" text-anchor="middle" font-family="Arial, Helvetica, sans-serif" font-size="46" font-weight="700" fill="#0F172A">${esc(title)}</text>
    <text x="600" y="1420" text-anchor="middle" font-family="Arial, Helvetica, sans-serif" font-size="36" fill="#475569">${esc(color)}</text>
  </svg>`
  return sharp(Buffer.from(svg)).jpeg({ quality: 88 }).toBuffer()
}
