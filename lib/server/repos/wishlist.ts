import 'server-only'
import { ApiError } from '../api'
import type { Queryable } from '../db'

// A logged-in buyer's saved products, per store (db/store/0004_wishlist.sql).

const MAX_ITEMS = 500

/** Product ids, newest saved first. */
export async function wishlistIds(q: Queryable, storeId: string, customerId: string): Promise<string[]> {
  const rows = await q.query<{ product_id: string }>(
    'select product_id from wishlist_items where store_id = $1 and customer_id = $2 order by created_at desc limit $3', [storeId, customerId, MAX_ITEMS])
  return rows.map((r) => r.product_id)
}

/** Save or remove one product. Only live products of this store can be saved. */
export async function setWishlisted(q: Queryable, storeId: string, customerId: string, productId: string, on: boolean) {
  if (!on) {
    await q.query('delete from wishlist_items where store_id = $1 and customer_id = $2 and product_id = $3', [storeId, customerId, productId])
    return
  }
  const [p] = await q.query<{ id: string }>(`select id from products where store_id = $1 and id = $2 and status = 'active'`, [storeId, productId])
  if (!p) throw new ApiError(404, 'This product is no longer available')
  const [{ n }] = await q.query<{ n: number }>('select count(*)::int as n from wishlist_items where store_id = $1 and customer_id = $2', [storeId, customerId])
  if (n >= MAX_ITEMS) throw new ApiError(400, `Your wishlist is full (${MAX_ITEMS} products). Remove some first.`)
  await q.query(
    'insert into wishlist_items (store_id, customer_id, product_id) values ($1, $2, $3) on conflict do nothing', [storeId, customerId, productId])
}
