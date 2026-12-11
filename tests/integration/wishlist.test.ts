import { beforeAll, describe, expect, it } from 'vitest'

// Wishlist rules against a real (in-memory) Postgres running the same migrations as production.

import { openPglite, type Db } from '@/lib/server/db/driver'
import { migrate } from '@/lib/server/db/migrate'
import { seedDemoIfEmpty } from '@/lib/server/db/seed'
import { findOrCreateCustomer } from '@/lib/server/repos/customers'
import { listStoreCatalog, listStoreProducts } from '@/lib/server/repos/products'
import { setWishlisted, wishlistIds } from '@/lib/server/repos/wishlist'
import type { StoreRow } from '@/lib/server/repos/stores'

let db: Db
let store: StoreRow
let productIds: string[]

beforeAll(async () => {
  db = await openPglite('memory')
  await migrate(db)
  await seedDemoIfEmpty(db)
  ;[store] = await db.query<StoreRow>(`select * from stores where slug = 'demo'`)
  productIds = (await db.query<{ id: string }>(`select id from products where store_id = $1 and status = 'active' order by created_at limit 3`, [store.id])).map((r) => r.id)
})

describe('wishlist', () => {
  it('saves per buyer, newest first, without duplicates', async () => {
    const a = await findOrCreateCustomer(db, store.id, { mobile: '+919000011111' })
    const b = await findOrCreateCustomer(db, store.id, { mobile: '+919000022222' })
    await setWishlisted(db, store.id, a.id, productIds[0], true)
    await new Promise((r) => setTimeout(r, 5))
    await setWishlisted(db, store.id, a.id, productIds[1], true)
    await setWishlisted(db, store.id, a.id, productIds[1], true) // twice = once
    expect(await wishlistIds(db, store.id, a.id)).toEqual([productIds[1], productIds[0]])
    expect(await wishlistIds(db, store.id, b.id)).toEqual([]) // other buyers never see it

    await setWishlisted(db, store.id, a.id, productIds[0], false)
    expect(await wishlistIds(db, store.id, a.id)).toEqual([productIds[1]])
  })

  it('refuses products that are not on sale or belong to another store', async () => {
    const a = await findOrCreateCustomer(db, store.id, { mobile: '+919000033333' })
    await expect(setWishlisted(db, store.id, a.id, '00000000-0000-4000-8000-000000000000', true)).rejects.toThrow(/no longer available/)
    await db.query(`update products set status = 'draft' where id = $1`, [productIds[2]])
    await expect(setWishlisted(db, store.id, a.id, productIds[2], true)).rejects.toThrow(/no longer available/)
    await db.query(`update products set status = 'active' where id = $1`, [productIds[2]])
  })

  it('loads only the saved products for the wishlist page (both themes)', async () => {
    const ids = productIds.slice(0, 2)
    const cards = await listStoreProducts(db, store.id, { limit: 100, ids })
    expect(cards.map((c) => c.id).sort()).toEqual([...ids].sort())
    const quick = await listStoreCatalog(db, store.id, { limit: 100, ids })
    expect(quick.map((c) => c.id).sort()).toEqual([...ids].sort())
  })

  it('is removed with the buyer', async () => {
    const a = await findOrCreateCustomer(db, store.id, { mobile: '+919000044444' })
    await setWishlisted(db, store.id, a.id, productIds[0], true)
    await db.query('delete from customers where id = $1', [a.id])
    const [{ n }] = await db.query<{ n: number }>('select count(*)::int as n from wishlist_items where customer_id = $1', [a.id])
    expect(n).toBe(0)
  })
})
