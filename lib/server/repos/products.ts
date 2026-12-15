import 'server-only'
import { ApiError } from '../api'
import { isUniqueViolation, pgArray, type Db, type Queryable } from '../db'
import { audit } from '../security/limits'
import { assertCanAddProducts, planUsage } from './subscriptions'
import { indexNodes, leafNodes, priceRange, type TreeNode } from '@/lib/shared/priceTree'
import type { ProductInput } from '@/lib/shared/schemas'
import type { EditorInitial } from '@/app/admin/[store]/products/ProductEditor'
import { slugify } from '@/lib/shared/text'
import { productOptions } from '@/lib/shared/storeFilters'
import { sanitizeDescription } from '../security/sanitize'
import { deleteFiles, releaseImageObjects, type StoredFile } from '../storage'
import { productCategoryIds, setProductCategories } from './categories'

// Catalog (plans/08-product-catalog.md). Every function takes storeId first and filters by it.

export type ProductImage = { id: string; galleryId: string; position: number; variants: Record<string, string>; alt: string | null; width: number | null; height: number | null }

const MAX_CHILDREN = 30
const MAX_LEAVES = 300

/** Shape rules the zod schema can't express: depths, parents, unique values, leaf data, limits. */
export function checkTree(input: Pick<ProductInput, 'levels' | 'nodes' | 'sku'>): Record<string, string> {
  const errors: Record<string, string> = {}
  const depthCount = input.levels.length
  const ids = new Set<string>()
  const byId = new Map(input.nodes.map((n) => [n.id, n]))
  const siblings = new Map<string, Set<string>>()
  for (const n of input.nodes) {
    if (ids.has(n.id)) errors[`nodes.${n.id}`] = 'Duplicate item'
    ids.add(n.id)
    if (n.depth > depthCount) errors[`nodes.${n.id}`] = 'Item is deeper than the levels'
    const parent = n.parentId ? byId.get(n.parentId) : null
    if (n.depth === 1 ? n.parentId !== null : !parent || parent.depth !== n.depth - 1) errors[`nodes.${n.id}`] = 'Item is in the wrong place'
    const key = n.parentId ?? 'root'
    const set = siblings.get(key) ?? new Set()
    const v = n.value.trim().toLowerCase()
    if (set.has(v)) errors[`nodes.${n.id}`] = `"${n.value}" is listed twice at the same level`
    set.add(v)
    siblings.set(key, set)
  }
  for (const [key, set] of siblings) if (set.size > MAX_CHILDREN) errors[`nodes.${key}`] = `At most ${MAX_CHILDREN} values per level`
  if (depthCount > 0) {
    const leaves = leafNodes(input.nodes as TreeNode[])
    if (input.nodes.length > 0 && leaves.some((l) => l.depth !== depthCount)) errors.nodes = `Every ${input.levels[0]?.name ?? 'value'} needs at least one ${input.levels[depthCount - 1]?.name ?? 'value'}`
    if (leaves.length > MAX_LEAVES) errors.nodes = `At most ${MAX_LEAVES} sellable items per product`
    for (const l of leaves) if (!l.sku) errors[`nodes.${l.id}`] = 'Each sellable item needs a SKU'
    if (input.nodes.length === 0) errors.nodes = `Add at least one ${input.levels[0].name}`
  }
  const skus = new Set<string>()
  for (const n of input.nodes) if (n.sku) {
    if (skus.has(n.sku) || n.sku === input.sku) errors[`nodes.${n.id}`] = `SKU ${n.sku} is used twice`
    skus.add(n.sku)
  }
  return errors
}

async function uniqueSlug(q: Queryable, storeId: string, title: string, exceptId?: string) {
  const base = slugify(title) || 'product'
  for (let i = 0; i < 50; i++) {
    const slug = i ? `${base}-${i + 1}` : base
    const [hit] = await q.query('select id from products where store_id = $1 and slug = $2 and id <> coalesce($3::uuid, gen_random_uuid())', [storeId, slug, exceptId ?? null])
    if (!hit) return slug
  }
  return `${base}-${Date.now().toString(36)}`
}

async function writeTree(q: Queryable, storeId: string, productId: string, input: ProductInput, actorId: string, isNew: boolean) {
  const existing = isNew ? [] : await q.query<{ id: string; stock: number | null; depth: number }>('select id, stock, depth from product_nodes where store_id = $1 and product_id = $2', [storeId, productId])
  const existingById = new Map(existing.map((n) => [n.id, n]))
  // Node IDs come from the browser: a new ID must not belong to any other product.
  const newIds = input.nodes.filter((n) => !existingById.has(n.id)).map((n) => n.id)
  if (newIds.length) {
    const taken = await q.query('select id from product_nodes where id = any($1::uuid[])', [`{${newIds.join(',')}}`])
    if (taken.length) throw new ApiError(400, 'Please reload the page and try again', 'stale_nodes')
  }
  const keep = new Set(input.nodes.map((n) => n.id))
  const removed = existing.filter((n) => !keep.has(n.id)).map((n) => n.id)
  // Photos of a removed colour go with it (and free their space). A product that gets levels
  // loses its product-level photos, because photos then live on each colour.
  const goneGalleries = [...removed, ...(input.levels.length ? [productId] : [])]
  let goneFiles: StoredFile[] = []
  if (goneGalleries.length) {
    const arr = `{${goneGalleries.join(',')}}`
    const gone = await q.query<{ storage_object_ids: string[] | string }>(
      `delete from product_images where store_id = $1 and product_id = $3 and gallery_id = any($2::uuid[]) returning storage_object_ids`, [storeId, arr, productId])
    // Files still used by a copied product stay (releaseImageObjects checks).
    goneFiles = await releaseImageObjects(q, storeId, gone.map((r) => r.storage_object_ids))
  }
  if (removed.length) {
    await q.query(`delete from product_nodes where store_id = $1 and id = any($2::uuid[])`, [storeId, `{${removed.join(',')}}`])
  }
  await q.query('delete from product_levels where store_id = $1 and product_id = $2', [storeId, productId])
  for (const [i, l] of input.levels.entries()) {
    await q.query('insert into product_levels (store_id, product_id, depth, name, kind) values ($1, $2, $3, $4, $5)', [storeId, productId, i + 1, l.name, l.kind])
  }
  const leaves = new Set(leafNodes(input.nodes as TreeNode[]).map((n) => n.id))
  const ordered = [...input.nodes].sort((a, b) => a.depth - b.depth)
  // Clear SKUs first so swapping two SKUs in one save does not hit the unique index.
  if (existing.length) await q.query('update product_nodes set sku = null where store_id = $1 and product_id = $2', [storeId, productId])
  for (const n of ordered) {
    const isLeaf = leaves.has(n.id) && input.levels.length > 0
    const stock = isLeaf ? n.stock ?? 0 : null
    await q.query(
      `insert into product_nodes (id, store_id, product_id, parent_id, depth, value, color_hex, price_paise, sku, stock, is_active, position)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
       on conflict (id) do update set parent_id = excluded.parent_id, depth = excluded.depth, value = excluded.value,
         color_hex = excluded.color_hex, price_paise = excluded.price_paise, sku = excluded.sku, stock = excluded.stock,
         is_active = excluded.is_active, position = excluded.position
       where product_nodes.store_id = $2 and product_nodes.product_id = $3`,
      [n.id, storeId, productId, n.parentId, n.depth, n.value.trim(), n.colorHex ?? null, n.pricePaise, isLeaf ? n.sku : null, stock, n.isActive, n.position])
    const before = existingById.get(n.id)?.stock ?? null
    if (isLeaf && stock !== before) {
      const delta = (stock ?? 0) - (before ?? 0)
      if (delta !== 0) {
        await q.query(`insert into inventory_movements (store_id, product_id, node_id, delta, reason, ref_type, note, actor_id, stock_after) values ($1, $2, $3, $4, $5, 'product', $6, $7, $8)`,
          [storeId, productId, n.id, delta, before === null ? 'opening' : 'adjust', before === null ? 'Opening stock' : 'Changed in product editor', actorId, stock])
      }
    }
  }
  // A product with no options keeps its own stock (null = not tracked). With options, stock lives on each item.
  const [prod] = await q.query<{ stock: number | null }>('select stock from products where store_id = $1 and id = $2', [storeId, productId])
  const nextStock = input.levels.length ? null : input.stock ?? null
  const prevStock = prod?.stock ?? null
  if (nextStock !== prevStock) {
    await q.query('update products set stock = $3 where store_id = $1 and id = $2', [storeId, productId, nextStock])
    if (nextStock !== null) {
      await q.query(`insert into inventory_movements (store_id, product_id, node_id, delta, reason, ref_type, note, actor_id, stock_after) values ($1, $2, null, $3, $4, 'product', $5, $6, $7)`,
        [storeId, productId, nextStock - (prevStock ?? 0), prevStock === null ? 'opening' : 'adjust', prevStock === null ? 'Opening stock' : 'Changed in product editor', actorId, nextStock])
    }
  }
  return goneFiles
}


function productParams(storeId: string, input: ProductInput, slug: string) {
  return [storeId, input.sku, input.title, slug, sanitizeDescription(input.descriptionHtml), input.gstRate, input.hsn ?? null, input.unit,
    input.minOrderQty, input.basePricePaise, input.mrpPaise ?? null, input.lowStockAt, input.status]
}

function treeErrors(input: ProductInput) {
  const errors = checkTree(input)
  if (Object.keys(errors).length) throw new ApiError(400, Object.values(errors)[0], 'tree', errors)
}

/**
 * A product copied from another starts with the same photos: new product_images rows that point at
 * the same stored files (no upload, no extra storage). Deleting a photo later only removes the files
 * once no product uses them (releaseImageObjects). Returns how many photos were copied.
 */
async function copyPhotos(q: Queryable, storeId: string, productId: string, input: ProductInput): Promise<number> {
  const { fromProductId, galleries } = input.copyPhotos!
  const [src] = await q.query('select id from products where store_id = $1 and id = $2', [storeId, fromProductId])
  if (!src) return 0 // not this store's product: copy nothing
  // Where photos may go: each colour (first level) of the new product, or the product itself without options.
  const colours = new Set(input.nodes.filter((n) => n.depth === 1).map((n) => n.id))
  const used = new Set<string>()
  let copied = 0
  for (const g of galleries) {
    const to = g.to === 'product' ? (input.levels.length ? null : productId) : colours.has(g.to) ? g.to : null
    if (!to || used.has(to)) continue // colour removed before saving, or already filled
    used.add(to)
    const rows = await q.query(
      `insert into product_images (store_id, product_id, gallery_id, storage_object_ids, variants, width, height, bytes, alt, position)
       select store_id, $3, $4, storage_object_ids, variants, width, height, bytes, alt, position
       from product_images where store_id = $1 and product_id = $2 and gallery_id = $5 and position < 5
       returning id`, [storeId, fromProductId, productId, to, g.from])
    copied += rows.length
  }
  return copied
}

/** Products a new product can be copied from (newest first). */
export async function listCopySources(q: Queryable, storeId: string) {
  return q.query<{ id: string; title: string; sku: string; status: string }>(
    `select id, title, sku, status from products where store_id = $1 order by status = 'archived', updated_at desc limit 1000`, [storeId])
}

export async function createProduct(db: Db, storeId: string, input: ProductInput, actorId: string): Promise<string> {
  treeErrors(input)
  try {
    const out = await db.tx(async (q) => {
      await assertCanAddProducts(q, storeId, 1)
      const slug = await uniqueSlug(q, storeId, input.title)
      const [p] = await q.query<{ id: string }>(
        `insert into products (store_id, sku, title, slug, description_html, gst_rate, hsn, unit, min_order_qty, base_price_paise, mrp_paise, low_stock_at, status, position)
         values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, coalesce((select max(position) + 1 from products where store_id = $1), 0)) returning id`,
        productParams(storeId, input, slug))
      await writeTree(q, storeId, p.id, input, actorId, true)
      await setProductCategories(q, storeId, p.id, input.categoryIds ?? [])
      const copied = input.copyPhotos ? await copyPhotos(q, storeId, p.id, input) : 0
      await audit(q, { actorType: 'admin', actorId, storeId, action: 'product.create', targetType: 'product', targetId: p.id,
        after: { sku: input.sku, title: input.title, ...(input.copyPhotos ? { copiedFrom: input.copyPhotos.fromProductId, photos: copied } : {}) } })
      return p.id
    })
    return out
  } catch (e) {
    if (isUniqueViolation(e)) throw new ApiError(409, 'This SKU is already used in your store', 'sku_taken', { sku: 'Already used' })
    throw e
  }
}

export async function saveProduct(db: Db, storeId: string, productId: string, input: ProductInput, actorId: string) {
  treeErrors(input)
  try {
    const gone = await db.tx(async (q) => {
      const [p] = await q.query<{ updated_at: Date; status: string; title: string }>('select updated_at, status, title from products where store_id = $1 and id = $2 for update', [storeId, productId])
      if (!p) throw new ApiError(404, 'Product not found')
      if (input.updatedAt && new Date(input.updatedAt).getTime() !== new Date(p.updated_at).getTime()) {
        throw new ApiError(409, 'Someone else changed this product. Reload to see their changes.', 'conflict')
      }
      if (p.status === 'archived') throw new ApiError(409, 'Restore this product before editing it')
      const slug = p.title === input.title ? undefined : await uniqueSlug(q, storeId, input.title, productId)
      const params = productParams(storeId, input, slug ?? '')
      await q.query(
        `update products set sku = $2, title = $3, slug = coalesce(nullif($4, ''), slug), description_html = $5, gst_rate = $6, hsn = $7, unit = $8,
           min_order_qty = $9, base_price_paise = $10, mrp_paise = $11, low_stock_at = $12, status = $13
         where store_id = $1 and id = $14`, [...params, productId])
      const keys = await writeTree(q, storeId, productId, input, actorId, false)
      await setProductCategories(q, storeId, productId, input.categoryIds ?? [])
      await audit(q, { actorType: 'admin', actorId, storeId, action: 'product.save', targetType: 'product', targetId: productId, after: { sku: input.sku, status: input.status } })
      return keys
    })
    await deleteFiles(gone)
  } catch (e) {
    if (isUniqueViolation(e)) throw new ApiError(409, 'A SKU in this product is already used by another product', 'sku_taken')
    throw e
  }
}

export async function setArchived(db: Db, storeId: string, ids: string[], archived: boolean, actorId: string) {
  return db.tx(async (q) => {
    if (!archived) {
      // Restore only what fits in the plan; report the rest.
      await assertCanAddProducts(q, storeId, 0) // locks the store and needs an active plan
      const u = await planUsage(q, storeId)
      const free = Math.max(0, u.limit - u.used)
      const restore = ids.slice(0, free)
      const skipped = ids.slice(free)
      if (restore.length) {
        await q.query(`update products set status = case when archived_reason = 'plan_limit' then 'active' else 'draft' end, archived_reason = null where store_id = $1 and id = any($2::uuid[]) and status = 'archived'`, [storeId, `{${restore.join(',')}}`])
      }
      await audit(q, { actorType: 'admin', actorId, storeId, action: 'product.restore', after: { restore, skipped } })
      return { changed: restore.length, skipped: skipped.length }
    }
    const rows = await q.query(`update products set status = 'archived', archived_reason = 'manual' where store_id = $1 and id = any($2::uuid[]) and status <> 'archived' returning id`, [storeId, `{${ids.join(',')}}`])
    await audit(q, { actorType: 'admin', actorId, storeId, action: 'product.archive', after: { ids } })
    return { changed: rows.length, skipped: 0 }
  })
}

/**
 * Deletes products for good: options, photos and wishlist entries go with them (cascade). Past orders
 * keep their own copy of title/SKU/price, so bills and history stay intact. Photo files shared with a
 * copied product are kept (releaseImageObjects).
 */
export async function deleteProducts(db: Db, storeId: string, ids: string[], actorId: string) {
  const { gone, files } = await db.tx(async (q) => {
    const photos = await q.query<{ storage_object_ids: string[] | string }>(
      'select storage_object_ids from product_images where store_id = $1 and product_id = any($2::uuid[])', [storeId, pgArray(ids)])
    const gone = await q.query<{ id: string; sku: string; title: string }>(
      'delete from products where store_id = $1 and id = any($2::uuid[]) returning id, sku, title', [storeId, pgArray(ids)])
    const files: StoredFile[] = gone.length ? await releaseImageObjects(q, storeId, photos.map((p) => p.storage_object_ids)) : []
    if (gone.length) await audit(q, { actorType: 'admin', actorId, storeId, action: 'product.delete', before: { products: gone } })
    return { gone, files }
  })
  await deleteFiles(files)
  return { changed: gone.length, skipped: ids.length - gone.length }
}

export async function getProductForEditor(q: Queryable, storeId: string, productId: string) {
  const [p] = await q.query<any>('select * from products where store_id = $1 and id = $2', [storeId, productId])
  if (!p) return null
  const levels = await q.query<any>('select depth, name, kind from product_levels where store_id = $1 and product_id = $2 order by depth', [storeId, productId])
  const nodes = await q.query<any>(
    `select id, parent_id as "parentId", depth, value, color_hex as "colorHex", price_paise as "pricePaise", sku, stock, is_active as "isActive", position
     from product_nodes where store_id = $1 and product_id = $2 order by depth, position`, [storeId, productId])
  const [images, categoryIds] = await Promise.all([listImages(q, storeId, productId), productCategoryIds(q, storeId, productId)])
  return { product: p, levels, nodes: nodes as TreeNode[], images, categoryIds }
}

/** The product editor's form data (edit page, and copying a product into a new one). */
export function toEditorInitial(data: NonNullable<Awaited<ReturnType<typeof getProductForEditor>>>): EditorInitial {
  const p = data.product
  return {
    id: p.id, updatedAt: new Date(p.updated_at).toISOString(), status: p.status, sku: p.sku, title: p.title, descriptionHtml: p.description_html, gstRate: Number(p.gst_rate),
    hsn: p.hsn ?? '', unit: p.unit, minOrderQty: p.min_order_qty, basePricePaise: Number(p.base_price_paise), mrpPaise: p.mrp_paise == null ? null : Number(p.mrp_paise),
    lowStockAt: p.low_stock_at, stock: p.stock == null ? null : Number(p.stock), levels: data.levels.map((l: any) => ({ name: l.name, kind: l.kind })),
    nodes: data.nodes.map((n) => ({ ...n, pricePaise: n.pricePaise == null ? null : Number(n.pricePaise) })), images: data.images as EditorInitial['images'],
    categoryIds: data.categoryIds,
  }
}

export async function listImages(q: Queryable, storeId: string, productId: string): Promise<ProductImage[]> {
  return q.query<ProductImage>(
    `select id, gallery_id as "galleryId", position, variants, alt, width, height from product_images
     where store_id = $1 and product_id = $2 order by gallery_id, position`, [storeId, productId])
}

export async function listProductsAdmin(q: Queryable, storeId: string, o: { search?: string; status?: string; page?: number; pageSize?: number }) {
  const page = Math.max(1, o.page ?? 1)
  const size = Math.min(100, o.pageSize ?? 25)
  const params: unknown[] = [storeId]
  let where = 'p.store_id = $1'
  if (o.status && ['draft', 'active', 'archived'].includes(o.status)) { params.push(o.status); where += ` and p.status = $${params.length}` }
  else where += ` and p.status <> 'archived'`
  if (o.search) { params.push(`%${o.search.toLowerCase()}%`); where += ` and (lower(p.title) like $${params.length} or lower(p.sku) like $${params.length})` }
  const [{ total }] = await q.query<{ total: number }>(`select count(*)::int as total from products p where ${where}`, params)
  params.push(size, (page - 1) * size)
  const rows = await q.query<any>(
    `select p.id, p.sku, p.title, p.status, p.archived_reason, p.base_price_paise, p.updated_at, p.low_stock_at,
       (select variants->>'400' from product_images i where i.product_id = p.id order by (i.gallery_id = p.id) desc, i.gallery_id, i.position limit 1) as thumb,
       (select coalesce(sum(stock), 0)::int from product_nodes n where n.product_id = p.id and n.stock is not null) as stock,
       (select count(*)::int from product_nodes n where n.product_id = p.id and n.sku is not null) as variants,
       (select coalesce(json_agg(json_build_object('id', n.id, 'parentId', n.parent_id, 'depth', n.depth, 'value', n.value, 'pricePaise', n.price_paise, 'isActive', n.is_active, 'position', n.position, 'colorHex', n.color_hex)), '[]')
          from product_nodes n where n.product_id = p.id) as nodes
     from products p where ${where} order by p.position desc, p.created_at desc limit $${params.length - 1} offset $${params.length}`, params)
  return {
    total, page, pageSize: size,
    rows: rows.map((r) => {
      const nodes = (typeof r.nodes === 'string' ? JSON.parse(r.nodes) : r.nodes) as TreeNode[]
      const [min, max] = priceRange(nodes, r.base_price_paise)
      const colors = nodes.filter((n) => n.depth === 1 && n.colorHex).sort((a, b) => a.position - b.position).map((n) => n.colorHex as string)
      return { ...r, nodes: undefined, priceMin: min, priceMax: max, colors }
    }),
  }
}

// ── Storefront reads (only active products, never more than the plan limit) ─────
/** categoryIds: only products in ANY of these categories. Each card carries its category ids (home page sections). */
export async function listStoreProducts(q: Queryable, storeId: string, o: { search?: string; limit: number; sort?: string; offset?: number; take?: number; ids?: string[]; categoryIds?: string[] }) {
  const params: unknown[] = [storeId, o.limit]
  let search = ''
  if (o.search) { params.push(`%${o.search.toLowerCase()}%`); search = `and (lower(title) like $${params.length} or lower(sku) like $${params.length})` }
  if (o.ids) { params.push(pgArray(o.ids)); search += ` and p.id = any($${params.length}::uuid[])` }
  if (o.categoryIds?.length) { params.push(pgArray(o.categoryIds)); search += ` and exists (select 1 from product_categories pc where pc.product_id = p.id and pc.category_id = any($${params.length}::uuid[]))` }
  const rows = await q.query<any>(
    `with visible as (select * from products where store_id = $1 and status = 'active' order by position desc, created_at desc limit $2)
     select p.id, p.slug, p.title, p.sku, p.base_price_paise, p.mrp_paise, p.created_at, p.unit,
       (select coalesce(json_agg(json_build_object('id', n.id, 'parentId', n.parent_id, 'depth', n.depth, 'value', n.value, 'pricePaise', n.price_paise,
          'isActive', n.is_active, 'position', n.position, 'colorHex', n.color_hex, 'stock', n.stock, 'sku', n.sku)), '[]') from product_nodes n where n.product_id = p.id) as nodes,
       (select coalesce(json_agg(json_build_object('galleryId', i.gallery_id, 'position', i.position, 'variants', i.variants) order by i.position), '[]')
          from product_images i where i.product_id = p.id) as images,
       (select coalesce(json_agg(pc.category_id), '[]') from product_categories pc where pc.product_id = p.id) as cats,
       (select coalesce(json_agg(json_build_object('depth', l.depth, 'name', l.name, 'kind', l.kind) order by l.depth), '[]') from product_levels l where l.product_id = p.id) as lv
     from visible p where true ${search} order by p.position desc, p.created_at desc`, params)
  const cards = rows.map((r) => {
    const nodes = (typeof r.nodes === 'string' ? JSON.parse(r.nodes) : r.nodes) as TreeNode[]
    const images = (typeof r.images === 'string' ? JSON.parse(r.images) : r.images) as Array<{ galleryId: string; position: number; variants: Record<string, string> }>
    const { children } = indexNodes(nodes)
    const firstLevel = (children.get(null) ?? []).filter((n) => n.isActive)
    const coverGallery = firstLevel[0]?.id ?? r.id
    const cover = images.filter((i) => i.galleryId === coverGallery).sort((a, b) => a.position - b.position)[0] ?? images[0]
    const [min, max] = priceRange(nodes, r.base_price_paise)
    const inStock = nodes.length === 0 || leafNodes(nodes).some((n) => n.isActive && (n.stock ?? 0) > 0)
    const options = productOptions((typeof r.lv === 'string' ? JSON.parse(r.lv) : r.lv) as Array<{ depth: number; name: string; kind: string }>, nodes)
    return { id: r.id, slug: r.slug, title: r.title, priceMin: min, priceMax: max, mrpPaise: r.mrp_paise, image: cover?.variants?.['1000'] ?? null,
      colors: firstLevel.filter((n) => n.colorHex).map((n) => ({ value: n.value, hex: n.colorHex! })), inStock, createdAt: r.created_at,
      categoryIds: (typeof r.cats === 'string' ? JSON.parse(r.cats) : r.cats) as string[], options }
  })
  if (o.sort === 'price_asc') cards.sort((a, b) => a.priceMin - b.priceMin)
  else if (o.sort === 'price_desc') cards.sort((a, b) => b.priceMax - a.priceMax)
  else if (o.sort === 'oldest') cards.reverse()
  else if (o.sort === 'name') cards.sort((a, b) => a.title.localeCompare(b.title, 'en', { sensitivity: 'base', numeric: true }))
  return cards
}

export async function getStoreProduct(q: Queryable, storeId: string, slug: string, limit: number) {
  const [p] = await q.query<any>(
    `with visible as (select id from products where store_id = $1 and status = 'active' order by position desc, created_at desc limit $3)
     select p.* from products p join visible v on v.id = p.id where p.slug = $2`, [storeId, slug, limit])
  if (!p) return null
  const levels = await q.query<any>('select depth, name, kind from product_levels where product_id = $1 order by depth', [p.id])
  const nodes = await q.query<TreeNode>(
    `select id, parent_id as "parentId", depth, value, color_hex as "colorHex", price_paise as "pricePaise", sku, stock, is_active as "isActive", position
     from product_nodes where store_id = $1 and product_id = $2 order by depth, position`, [storeId, p.id])
  const images = await listImages(q, storeId, p.id)
  return { product: p, levels, nodes, images }
}

// ── Theme 2 ("quick order"): the whole catalog on one page, each product complete ──────
export type QuickProduct = {
  id: string; slug: string; title: string; sku: string; descriptionHtml: string; descriptionText: string
  basePricePaise: number; mrpPaise: number | null; gstRate: number; hsn: string | null; unit: string; minOrderQty: number; stock: number | null
  levels: Array<{ name: string; kind: string }>; nodes: TreeNode[]
  images: Array<{ id: string; galleryId: string; position: number; variants: Record<string, string>; alt: string | null }>
  categoryIds: string[]
}

const htmlText = (html: string) => html.replace(/<\/(p|li|h3|h4)>/gi, ' ').replace(/<br\s*\/?>/gi, ' ').replace(/<[^>]+>/g, '')
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim()

export async function listStoreCatalog(q: Queryable, storeId: string, o: { search?: string; limit: number; sort?: string; slug?: string; ids?: string[]; categoryIds?: string[] }): Promise<QuickProduct[]> {
  const params: unknown[] = [storeId, o.limit]
  let where = 'true'
  if (o.ids) { params.push(pgArray(o.ids)); where += ` and id = any($${params.length}::uuid[])` }
  if (o.search) { params.push(`%${o.search.toLowerCase()}%`); where += ` and (lower(title) like $${params.length} or lower(sku) like $${params.length})` }
  if (o.slug) { params.push(o.slug); where += ` and slug = $${params.length}` }
  if (o.categoryIds?.length) { params.push(pgArray(o.categoryIds)); where += ` and exists (select 1 from product_categories pc where pc.product_id = visible.id and pc.category_id = any($${params.length}::uuid[]))` }
  const products = await q.query<any>(
    `with visible as (select * from products where store_id = $1 and status = 'active' order by position desc, created_at desc limit $2)
     select id, slug, title, sku, description_html, base_price_paise, mrp_paise, gst_rate, hsn, unit, min_order_qty, stock, position, created_at,
       (select coalesce(json_agg(pc.category_id), '[]') from product_categories pc where pc.product_id = visible.id) as cats from visible where ${where}
     order by position desc, created_at desc`, params)
  if (!products.length) return []
  const ids = `{${products.map((p) => p.id).join(',')}}`
  const [levels, nodes, images] = await Promise.all([
    q.query<any>('select product_id, depth, name, kind from product_levels where store_id = $1 and product_id = any($2::uuid[]) order by depth', [storeId, ids]),
    q.query<any>(
      `select product_id, id, parent_id as "parentId", depth, value, color_hex as "colorHex", price_paise as "pricePaise", sku, stock, is_active as "isActive", position
       from product_nodes where store_id = $1 and product_id = any($2::uuid[]) order by depth, position`, [storeId, ids]),
    q.query<any>(
      `select product_id, id, gallery_id as "galleryId", position, variants, alt from product_images where store_id = $1 and product_id = any($2::uuid[]) order by gallery_id, position`, [storeId, ids]),
  ])
  const byProduct = <T extends { product_id: string }>(rows: T[]) => {
    const m = new Map<string, T[]>()
    for (const r of rows) { const l = m.get(r.product_id) ?? []; l.push(r); m.set(r.product_id, l) }
    return m
  }
  const L = byProduct(levels), N = byProduct(nodes), I = byProduct(images)
  const out: QuickProduct[] = products.map((p) => ({
    id: p.id, slug: p.slug, title: p.title, sku: p.sku, descriptionHtml: p.description_html, descriptionText: htmlText(p.description_html),
    basePricePaise: Number(p.base_price_paise), mrpPaise: p.mrp_paise == null ? null : Number(p.mrp_paise), gstRate: Number(p.gst_rate), hsn: p.hsn, unit: p.unit,
    minOrderQty: p.min_order_qty, stock: p.stock == null ? null : Number(p.stock),
    levels: (L.get(p.id) ?? []).map((l) => ({ name: l.name, kind: l.kind })),
    nodes: (N.get(p.id) ?? []).map((n) => ({ id: n.id, parentId: n.parentId, depth: n.depth, value: n.value, colorHex: n.colorHex, sku: n.sku, isActive: n.isActive, position: n.position,
      pricePaise: n.pricePaise == null ? null : Number(n.pricePaise), stock: n.stock == null ? null : Number(n.stock) })),
    images: (I.get(p.id) ?? []).map((i) => ({ id: i.id, galleryId: i.galleryId, position: i.position, variants: i.variants, alt: i.alt })),
    categoryIds: (typeof p.cats === 'string' ? JSON.parse(p.cats) : p.cats) as string[],
  }))
  if (o.sort === 'price_asc' || o.sort === 'price_desc') {
    const low = (p: QuickProduct) => priceRange(p.nodes, p.basePricePaise)[0]
    out.sort((a, b) => (o.sort === 'price_asc' ? low(a) - low(b) : low(b) - low(a)))
  } else if (o.sort === 'oldest') out.reverse()
  else if (o.sort === 'name') out.sort((a, b) => a.title.localeCompare(b.title, 'en', { sensitivity: 'base', numeric: true }))
  return out
}
