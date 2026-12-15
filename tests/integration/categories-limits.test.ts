import { beforeAll, describe, expect, it } from 'vitest'

// Product categories (many per product), the seller's store limit and the master's exact product limit,
// against a real (in-memory) Postgres running the production migrations.

import { openPglite, type Db } from '@/lib/server/db/driver'
import { migrate } from '@/lib/server/db/migrate'
import { seedDemoIfEmpty } from '@/lib/server/db/seed'
import { createCategory, deleteCategory, listCategories, listStoreCategories, productCategoryIds, renameCategory, reorderCategories, setProductCategories } from '@/lib/server/repos/categories'
import { listStoreCatalog, listStoreProducts } from '@/lib/server/repos/products'
import { createPlan, createStore, updateStoreSettings } from '@/lib/server/repos/platform'
import { planSchema } from '@/lib/shared/schemas'
import { setMaxStores } from '@/lib/server/repos/users'
import { planUsage } from '@/lib/server/repos/subscriptions'
import type { StoreRow } from '@/lib/server/repos/stores'

let db: Db
let store: StoreRow
let actor: string
let ids: string[]

beforeAll(async () => {
  db = await openPglite('memory')
  await migrate(db)
  await seedDemoIfEmpty(db)
  ;[store] = await db.query<StoreRow>(`select * from stores where slug = 'demo'`)
  actor = store.admin_id
  ids = (await db.query<{ id: string }>(`select id from products where store_id = $1 and status = 'active' order by created_at limit 3`, [store.id])).map((r) => r.id)
})

describe('categories', () => {
  it('puts one product in many categories and filters the store by any of them', async () => {
    const sarees = await createCategory(db, store.id, 'Sarees', actor)
    const cotton = await createCategory(db, store.id, 'Cotton', actor)
    expect((await createCategory(db, store.id, 'sarees', actor)).id).toBe(sarees.id) // same name: no duplicate
    await setProductCategories(db, store.id, ids[0], [sarees.id, cotton.id])
    await setProductCategories(db, store.id, ids[1], [cotton.id])
    expect((await productCategoryIds(db, store.id, ids[0])).sort()).toEqual([sarees.id, cotton.id].sort())

    const limit = (await planUsage(db, store.id)).limit
    const bySarees = await listStoreProducts(db, store.id, { limit, categoryIds: [sarees.id] })
    expect(bySarees.map((p) => p.id)).toEqual([ids[0]])
    const either = await listStoreProducts(db, store.id, { limit, categoryIds: [sarees.id, cotton.id] })
    expect(either.map((p) => p.id).sort()).toEqual([ids[0], ids[1]].sort())
    expect(either.find((p) => p.id === ids[0])!.categoryIds.sort()).toEqual([sarees.id, cotton.id].sort())
    expect((await listStoreCatalog(db, store.id, { limit, categoryIds: [cotton.id] })).length).toBe(2)
    expect((await listStoreCategories(db, store.id)).map((c) => c.slug)).toEqual(['sarees', 'cotton'])

    await setProductCategories(db, store.id, ids[0], [cotton.id]) // edit: leaves Sarees
    expect(await productCategoryIds(db, store.id, ids[0])).toEqual([cotton.id])
    expect((await listStoreCategories(db, store.id)).map((c) => c.slug)).toEqual(['cotton']) // empty ones are hidden
  })

  it('renames, reorders and deletes without touching the products', async () => {
    const a = await createCategory(db, store.id, 'New arrivals', actor)
    await expect(renameCategory(db, store.id, a.id, 'Cotton', actor)).rejects.toMatchObject({ status: 409 })
    await renameCategory(db, store.id, a.id, 'Festive picks', actor)
    const all = await listCategories(db, store.id)
    const fest = all.find((c) => c.id === a.id)!
    expect(fest.slug).toBe('festive-picks')
    await reorderCategories(db, store.id, [...all.map((c) => c.id)].reverse())
    expect((await listCategories(db, store.id))[0].id).toBe(all[all.length - 1].id)
    await expect(reorderCategories(db, store.id, [a.id])).rejects.toMatchObject({ status: 409 })

    await setProductCategories(db, store.id, ids[2], [a.id])
    await deleteCategory(db, store.id, a.id, actor)
    expect(await productCategoryIds(db, store.id, ids[2])).toEqual([])
    expect((await db.query(`select id from products where id = $1`, [ids[2]])).length).toBe(1)
  })

  it('refuses a category of another store', async () => {
    const [other] = await db.query<{ id: string }>(`select id from stores where id <> $1 limit 1`, [store.id])
    if (!other) return
    const foreign = await createCategory(db, other.id, 'Theirs', actor)
    await expect(setProductCategories(db, store.id, ids[0], [foreign.id])).rejects.toMatchObject({ status: 400 })
  })
})

describe('master limits', () => {
  it('stops a seller at their store limit', async () => {
    const [plan] = await db.query<{ id: string }>(`select id from platform_plans where archived_at is null order by price_paise limit 1`)
    const [{ n }] = await db.query<{ n: number }>(`select count(*)::int as n from stores where admin_id = $1`, [store.admin_id])
    await setMaxStores(db, store.admin_id, n, actor)
    const input = (slug: string) => ({ adminId: store.admin_id, name: 'Second shop', slug, planId: plan.id, startDate: new Date().toISOString().slice(0, 10),
      payment: { kind: 'due' as const, dueOn: new Date().toISOString().slice(0, 10) }, storageMode: 'supabase' as const, storageQuotaGb: 1, layout: 'classic' as const })
    await expect(createStore(db, input('second-shop'), actor)).rejects.toMatchObject({ status: 409, code: 'STORE_LIMIT' })
    await setMaxStores(db, store.admin_id, n + 1, actor)
    await expect(createStore(db, input('second-shop'), actor)).resolves.toHaveProperty('id')
    await setMaxStores(db, store.admin_id, null, actor)
  })

  it('an exact product limit overrides the plan and archives products over it', async () => {
    const live = async () => (await db.query<{ n: number }>(`select count(*)::int as n from products where store_id = $1 and status = 'active'`, [store.id]))[0].n
    const before = await live()
    expect(before).toBeGreaterThan(1)
    const r = await updateStoreSettings(db, store.id, { productLimit: 1 }, actor)
    expect(r.archived).toBe(before - 1)
    const u = await planUsage(db, store.id)
    expect(u.limit).toBe(1)
    expect(u.override).toBe(1)
    expect(await live()).toBe(1)
    await updateStoreSettings(db, store.id, { productLimit: null }, actor)
    expect((await planUsage(db, store.id)).override).toBeNull()
  })

  it('offers a 6-month plan whose period lasts 6 months', async () => {
    const id = await createPlan(db, planSchema.parse({ code: 'half-yearly', name: 'Half-yearly', billingPeriod: 'half_yearly', pricePaise: 499900, priceIncludesGst: false, maxProducts: 75, isPublic: true, features: [] }), actor)
    const [p] = await db.query<{ period_months: number }>('select period_months from platform_plans where id = $1', [id])
    expect(p.period_months).toBe(6)
    await setMaxStores(db, store.admin_id, null, actor)
    const { id: storeId } = await createStore(db, { adminId: store.admin_id, name: 'Six month shop', slug: 'six-month-shop', planId: id, startDate: '2027-01-15',
      payment: { kind: 'due', dueOn: '2027-01-15' }, storageMode: 'supabase', storageQuotaGb: 1, layout: 'classic' }, actor)
    const [sub] = await db.query<{ starts: string; ends: string }>(
      `select to_char(starts_at at time zone 'Asia/Kolkata', 'YYYY-MM-DD') as starts, to_char(ends_at at time zone 'Asia/Kolkata', 'YYYY-MM-DD') as ends from store_subscriptions where store_id = $1`, [storeId])
    expect(sub).toEqual({ starts: '2027-01-15', ends: '2027-07-14' })
  })

  it('offers a 3-year plan whose period lasts 36 months', async () => {
    const id = await createPlan(db, planSchema.parse({ code: 'three-years', name: '3 years', billingPeriod: 'three_years', pricePaise: 2499900, maxProducts: 150 }), actor)
    const { id: storeId } = await createStore(db, { adminId: store.admin_id, name: 'Three year shop', slug: 'three-year-shop', planId: id, startDate: '2027-01-15',
      payment: { kind: 'due', dueOn: '2027-01-15' }, storageMode: 'supabase', storageQuotaGb: 1, layout: 'classic' }, actor)
    const [sub] = await db.query<{ ends: string; months: number }>(
      `select to_char(ends_at at time zone 'Asia/Kolkata', 'YYYY-MM-DD') as ends, period_months as months from store_subscriptions where store_id = $1`, [storeId])
    expect(sub).toEqual({ ends: '2030-01-14', months: 36 })
  })
})
