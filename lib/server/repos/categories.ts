import 'server-only'
import { ApiError } from '../api'
import { pgArray, type Db, type Queryable } from '../db'
import { audit } from '../security/limits'
import { slugify } from '@/lib/shared/text'

// Product categories: a simple list per store (Sarees, Cotton, New arrivals…). A product can be in
// many (product_categories). `position` is the order of the chips and sections on the store.

export type Category = { id: string; name: string; slug: string; position: number; products: number }

export const MAX_CATEGORIES = 100

export async function listCategories(q: Queryable, storeId: string): Promise<Category[]> {
  return q.query<Category>(
    `select c.id, c.name, c.slug, c.position,
       (select count(*)::int from product_categories pc join products p on p.id = pc.product_id
         where pc.category_id = c.id and p.status <> 'archived') as products
     from categories c where c.store_id = $1 order by c.position, lower(c.name)`, [storeId])
}

/** Categories the store shows: at least one live product, in the seller's order. */
export async function listStoreCategories(q: Queryable, storeId: string) {
  return q.query<{ id: string; name: string; slug: string }>(
    `select c.id, c.name, c.slug from categories c where c.store_id = $1
       and exists (select 1 from product_categories pc join products p on p.id = pc.product_id where pc.category_id = c.id and p.status = 'active')
     order by c.position, lower(c.name)`, [storeId])
}

async function uniqueSlug(q: Queryable, storeId: string, name: string, exceptId?: string) {
  const base = slugify(name, 40) || 'category'
  for (let i = 0; i < 50; i++) {
    const slug = i ? `${base}-${i + 1}` : base
    const [hit] = await q.query('select id from categories where store_id = $1 and slug = $2 and id <> coalesce($3::uuid, gen_random_uuid())', [storeId, slug, exceptId ?? null])
    if (!hit) return slug
  }
  return `${base}-${Date.now().toString(36)}`
}

/** Adds a category, or returns the one with the same name (so "Add" twice never makes duplicates). */
export async function createCategory(db: Db, storeId: string, name: string, actorId: string) {
  return db.tx(async (q) => {
    const [same] = await q.query<{ id: string; name: string; slug: string }>('select id, name, slug from categories where store_id = $1 and lower(name) = lower($2)', [storeId, name])
    if (same) return same
    const [{ n }] = await q.query<{ n: number }>('select count(*)::int as n from categories where store_id = $1', [storeId])
    if (n >= MAX_CATEGORIES) throw new ApiError(409, `A store can have up to ${MAX_CATEGORIES} categories`)
    const [c] = await q.query<{ id: string; name: string; slug: string }>(
      `insert into categories (store_id, name, slug, position) values ($1, $2, $3, coalesce((select max(position) + 1 from categories where store_id = $1), 0))
       returning id, name, slug`, [storeId, name, await uniqueSlug(q, storeId, name)])
    await audit(q, { actorType: 'admin', actorId, storeId, action: 'category.create', targetType: 'category', targetId: c.id, after: { name } })
    return c
  })
}

export async function renameCategory(db: Db, storeId: string, id: string, name: string, actorId: string) {
  await db.tx(async (q) => {
    const [same] = await q.query('select id from categories where store_id = $1 and lower(name) = lower($2) and id <> $3', [storeId, name, id])
    if (same) throw new ApiError(409, 'You already have a category with this name', 'duplicate', { name: 'Already used' })
    const [c] = await q.query<{ id: string }>('update categories set name = $3, slug = $4 where store_id = $1 and id = $2 returning id', [storeId, id, name, await uniqueSlug(q, storeId, name, id)])
    if (!c) throw new ApiError(404, 'Category not found')
    await audit(q, { actorType: 'admin', actorId, storeId, action: 'category.rename', targetType: 'category', targetId: id, after: { name } })
  })
}

/** Deletes the category only; its products stay (they just leave this category). */
export async function deleteCategory(db: Db, storeId: string, id: string, actorId: string) {
  await db.tx(async (q) => {
    const [c] = await q.query<{ name: string }>('delete from categories where store_id = $1 and id = $2 returning name', [storeId, id])
    if (!c) throw new ApiError(404, 'Category not found')
    await audit(q, { actorType: 'admin', actorId, storeId, action: 'category.delete', targetType: 'category', targetId: id, before: { name: c.name } })
  })
}

/** New order: the full list of the store's category ids. */
export async function reorderCategories(db: Db, storeId: string, ids: string[]) {
  await db.tx(async (q) => {
    const have = new Set((await q.query<{ id: string }>('select id from categories where store_id = $1 for update', [storeId])).map((r) => r.id))
    if (ids.length !== have.size || ids.some((id) => !have.has(id))) throw new ApiError(409, 'The categories changed. Reload and try again.')
    for (const [i, id] of ids.entries()) await q.query('update categories set position = $2 where id = $1', [id, i])
  })
}

/** Puts a product in exactly these categories (ids of other stores are refused). */
export async function setProductCategories(q: Queryable, storeId: string, productId: string, ids: string[]) {
  const want = [...new Set(ids)]
  if (want.length) {
    const ok = await q.query<{ id: string }>('select id from categories where store_id = $1 and id = any($2::uuid[])', [storeId, pgArray(want)])
    if (ok.length !== want.length) throw new ApiError(400, 'A category was deleted. Reload and pick again.', 'category', { categoryIds: 'Pick again' })
  }
  await q.query('delete from product_categories where store_id = $1 and product_id = $2 and not (category_id = any($3::uuid[]))', [storeId, productId, pgArray(want)])
  for (const id of want) {
    await q.query('insert into product_categories (store_id, product_id, category_id) values ($1, $2, $3) on conflict do nothing', [storeId, productId, id])
  }
}

export async function productCategoryIds(q: Queryable, storeId: string, productId: string) {
  return (await q.query<{ category_id: string }>(
    `select pc.category_id from product_categories pc join categories c on c.id = pc.category_id
     where pc.store_id = $1 and pc.product_id = $2 order by c.position`, [storeId, productId])).map((r) => r.category_id)
}
