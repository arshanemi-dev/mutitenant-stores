import { beforeAll, describe, expect, it } from 'vitest'

// Deleting products for good, against a real (in-memory) Postgres running the production migrations.

import { openPglite, type Db } from '@/lib/server/db/driver'
import { migrate } from '@/lib/server/db/migrate'
import { seedDemoIfEmpty } from '@/lib/server/db/seed'
import { deleteProducts } from '@/lib/server/repos/products'
import type { StoreRow } from '@/lib/server/repos/stores'

let db: Db
let store: StoreRow
let other: StoreRow
let ids: string[]

const count = async (sql: string, params: unknown[]) => (await db.query<{ n: number }>(sql, params))[0].n

beforeAll(async () => {
  db = await openPglite('memory')
  await migrate(db)
  await seedDemoIfEmpty(db)
  const stores = await db.query<StoreRow>(`select * from stores order by slug = 'demo' desc, created_at`)
  store = stores[0]
  other = stores.find((s) => s.id !== store.id) ?? store
  ids = (await db.query<{ id: string }>(`select id from products where store_id = $1 order by created_at limit 2`, [store.id])).map((r) => r.id)
})

/** One photo row on a product, using the given stored file ids. */
async function photo(productId: string, objectIds: string[], position = 0) {
  await db.query(`insert into product_images (store_id, product_id, gallery_id, storage_object_ids, variants, position) values ($1, $2, $2, $3::uuid[], '{}', $4)`,
    [store.id, productId, `{${objectIds.join(',')}}`, position])
}
async function file(key: string) {
  const [r] = await db.query<{ id: string }>(`insert into storage_objects (store_id, provider, object_key, bytes, kind, status) values ($1, 'local', $2, 10, 'product_image', 'stored') returning id`, [store.id, key])
  return r.id
}

describe('delete products', () => {
  it('removes the product with its options and photos, but keeps files a copied product still uses', async () => {
    const [a, b] = ids
    const shared = await file('test/shared.webp')
    const own = await file('test/own.webp')
    await photo(a, [shared, own])
    await photo(b, [shared]) // b was copied from a: same file

    const r = await deleteProducts(db, store.id, [a], '00000000-0000-4000-8000-000000000001')
    expect(r).toEqual({ changed: 1, skipped: 0 })
    expect(await count('select count(*)::int as n from products where id = $1', [a])).toBe(0)
    expect(await count('select count(*)::int as n from product_nodes where product_id = $1', [a])).toBe(0)
    expect(await count('select count(*)::int as n from product_images where product_id = $1', [a])).toBe(0)

    const st = Object.fromEntries((await db.query<{ id: string; status: string }>('select id, status from storage_objects where id = any($1::uuid[])', [`{${shared},${own}}`])).map((x) => [x.id, x.status]))
    expect(st[own]).toBe('deleted')   // only a used it
    expect(st[shared]).toBe('stored') // b still shows it
    expect(await count(`select count(*)::int as n from audit_log where action = 'product.delete' and store_id = $1`, [store.id])).toBe(1)
  })

  it('never touches another store’s products', async () => {
    if (other.id === store.id) return
    const [theirs] = await db.query<{ id: string }>('select id from products where store_id = $1 limit 1', [other.id])
    if (!theirs) return
    const r = await deleteProducts(db, store.id, [theirs.id], '00000000-0000-4000-8000-000000000001')
    expect(r).toEqual({ changed: 0, skipped: 1 })
    expect(await count('select count(*)::int as n from products where id = $1', [theirs.id])).toBe(1)
  })
})
