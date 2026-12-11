import 'server-only'
import type { z } from 'zod'
import { ApiError } from '../api'
import type { Db, Queryable } from '../db'
import { audit } from '../security/limits'
import type { stockAdjustSchema } from '@/lib/shared/schemas'

// Inventory (plans/16 §3). A sellable item is a leaf of a product's option tree (e.g. Red / XL),
// or a product with no options. Stock changes are always logged in inventory_movements.

export type InventoryFilter = 'all' | 'low' | 'out' | 'untracked'
export type InventoryRow = {
  product_id: string; node_id: string | null; title: string; label: string | null; sku: string; stock: number | null; tracked: boolean
  low_stock_at: number; unit: string; price_paise: number; status: string; gst_rate: number; is_active: boolean; image: string | null; in_open_orders: number; last_move_at: Date | null
}

/** Every sellable item of the store (archived products left out), with its effective price and photo. */
const ITEMS = `
  with items as (
    select p.id as product_id, n.id as node_id, p.title, nullif(concat_ws(' / ', n2.value, n1.value, n.value), '') as label,
      coalesce(n.sku, p.sku) as sku, n.stock, true as tracked, p.low_stock_at, p.unit, p.status, p.gst_rate,
      coalesce(n.price_paise, n1.price_paise, n2.price_paise, p.base_price_paise) as price_paise,
      (n.is_active and coalesce(n1.is_active, true) and coalesce(n2.is_active, true)) as is_active,
      coalesce(n2.id, n1.id, n.id) as gallery_id
    from product_nodes n join products p on p.id = n.product_id
    left join product_nodes n1 on n1.id = n.parent_id
    left join product_nodes n2 on n2.id = n1.parent_id
    where n.store_id = $1 and p.status <> 'archived' and not exists (select 1 from product_nodes c where c.parent_id = n.id)
    union all
    select p.id, null, p.title, null, p.sku, p.stock, p.stock is not null, p.low_stock_at, p.unit, p.status, p.gst_rate, p.base_price_paise, true, p.id
    from products p where p.store_id = $1 and p.status <> 'archived' and not exists (select 1 from product_nodes n where n.product_id = p.id)
  )`

function filterSql(f: InventoryFilter) {
  if (f === 'low') return 'tracked and stock > 0 and stock <= low_stock_at'
  if (f === 'out') return 'tracked and stock <= 0'
  if (f === 'untracked') return 'not tracked'
  return 'true'
}

export async function listInventory(q: Queryable, storeId: string, o: { search?: string; filter?: InventoryFilter; page?: number; pageSize?: number; activeOnly?: boolean }) {
  const page = Math.max(1, o.page ?? 1)
  const size = Math.min(100, o.pageSize ?? 50)
  const params: unknown[] = [storeId]
  let where = filterSql(o.filter ?? 'all')
  if (o.activeOnly) where += ` and status = 'active' and is_active`
  if (o.search) {
    params.push(`%${o.search.toLowerCase()}%`)
    where += ` and (lower(title) like $${params.length} or lower(sku) like $${params.length} or lower(coalesce(label, '')) like $${params.length})`
  }
  const [{ total }] = await q.query<{ total: number }>(`${ITEMS} select count(*)::int as total from items where ${where}`, params)
  params.push(size, (page - 1) * size)
  const rows = await q.query<InventoryRow>(
    `${ITEMS}
     select items.*,
       (select variants->>'400' from product_images i where i.gallery_id = items.gallery_id order by position limit 1) as image,
       coalesce((select sum(oi.qty) from order_items oi join orders o on o.id = oi.order_id
                 where o.store_id = $1 and o.status = 'pending' and oi.product_id = items.product_id and oi.node_id is not distinct from items.node_id), 0)::int as in_open_orders,
       (select max(created_at) from inventory_movements m where m.store_id = $1 and m.product_id = items.product_id and m.node_id is not distinct from items.node_id) as last_move_at
     from items where ${where}
     order by (tracked and stock <= 0) desc, (tracked and stock <= low_stock_at) desc, title, label nulls first
     limit $${params.length - 1} offset $${params.length}`, params)
  return { rows: rows.map((r) => ({ ...r, price_paise: Number(r.price_paise), stock: r.stock == null ? null : Number(r.stock) })), total, page, pageSize: size }
}

export async function inventorySummary(q: Queryable, storeId: string) {
  const [s] = await q.query<any>(
    `${ITEMS}
     select count(*)::int as items,
       count(*) filter (where tracked and stock <= 0)::int as out_of_stock,
       count(*) filter (where tracked and stock > 0 and stock <= low_stock_at)::int as low,
       count(*) filter (where not tracked)::int as untracked,
       coalesce(sum(stock) filter (where tracked and stock > 0), 0)::bigint as units,
       coalesce(sum(stock::bigint * price_paise) filter (where tracked and stock > 0), 0)::bigint as value_paise
     from items`, [storeId])
  return { items: s.items, outOfStock: s.out_of_stock, low: s.low, untracked: s.untracked, units: Number(s.units), valuePaise: Number(s.value_paise) }
}

type AdjustInput = z.infer<typeof stockAdjustSchema>

/** Add stock (received), remove it (damaged / lost) or set the exact count — always logged with a reason. */
export async function adjustStock(db: Db, storeId: string, actorId: string, input: AdjustInput) {
  return db.tx(async (q) => {
    let before: number | null
    if (input.nodeId) {
      const [n] = await q.query<{ stock: number | null }>(
        `select n.stock from product_nodes n join products p on p.id = n.product_id
         where n.store_id = $1 and n.id = $2 and n.product_id = $3 and p.status <> 'archived' and not exists (select 1 from product_nodes c where c.parent_id = n.id)
         for update of n`, [storeId, input.nodeId, input.productId])
      if (!n) throw new ApiError(404, 'Item not found')
      before = n.stock
    } else {
      const [p] = await q.query<{ stock: number | null; options: number }>(
        `select stock, (select count(*)::int from product_nodes n where n.product_id = p.id) as options from products p where store_id = $1 and id = $2 and status <> 'archived' for update`, [storeId, input.productId])
      if (!p) throw new ApiError(404, 'Item not found')
      if (p.options > 0) throw new ApiError(400, 'Pick a colour / size of this product')
      before = p.stock
    }
    const from = before ?? 0
    const after = input.mode === 'add' ? from + input.qty : input.mode === 'remove' ? from - input.qty : input.qty
    if (after < 0) throw new ApiError(400, `Only ${from} in stock — you can remove at most ${from}.`, 'qty', { qty: `At most ${from}` })
    if (after === from && before !== null) return { stock: after, changed: false }
    if (input.nodeId) await q.query('update product_nodes set stock = $3 where store_id = $1 and id = $2', [storeId, input.nodeId, after])
    else await q.query('update products set stock = $3 where store_id = $1 and id = $2', [storeId, input.productId, after])
    await q.query(
      `insert into inventory_movements (store_id, product_id, node_id, delta, reason, ref_type, note, actor_id, stock_after) values ($1, $2, $3, $4, $5, 'manual', $6, $7, $8)`,
      [storeId, input.productId, input.nodeId, after - from, input.reason, input.note ?? null, actorId, after])
    await audit(q, { actorType: 'admin', actorId, storeId, action: 'stock.adjust', targetType: 'product', targetId: input.productId, before: { stock: before }, after: { stock: after, ...input } })
    return { stock: after, changed: true }
  })
}

/** Stock history: one item, or the latest changes in the whole store. */
export async function listMovements(q: Queryable, storeId: string, o: { productId?: string; nodeId?: string | null; limit?: number }) {
  const params: unknown[] = [storeId]
  let where = 'm.store_id = $1'
  if (o.productId) { params.push(o.productId); where += ` and m.product_id = $${params.length}` }
  if (o.productId && o.nodeId !== undefined) { params.push(o.nodeId); where += ` and m.node_id is not distinct from $${params.length}::uuid` }
  params.push(Math.min(200, o.limit ?? 50))
  return q.query<any>(
    `select m.id, m.delta, m.reason, m.note, m.created_at, m.stock_after, m.ref_type, m.ref_id, p.title,
       (select string_agg(a.value, ' / ' order by a.depth) from product_nodes a where a.id in (m.node_id, n.parent_id, (select parent_id from product_nodes x where x.id = n.parent_id))) as label,
       u.name as actor_name, o.order_no
     from inventory_movements m left join products p on p.id = m.product_id left join product_nodes n on n.id = m.node_id
     left join platform_users u on u.id = m.actor_id left join orders o on o.id = m.ref_id and m.ref_type = 'order'
     where ${where} order by m.created_at desc limit $${params.length}`, params)
}

/** CSV of the whole stock list (Excel opens it). */
export async function inventoryCsv(q: Queryable, storeId: string) {
  const rows = await q.query<any>(`${ITEMS} select * from items order by title, label nulls first`, [storeId])
  const cell = (v: unknown) => {
    const s = v == null ? '' : String(v)
    return /[",\n]/.test(s) || /^[=+\-@]/.test(s) ? `"${s.replace(/^([=+\-@])/, "'$1").replace(/"/g, '""')}"` : s
  }
  const head = ['Product', 'Option', 'SKU', 'Stock', 'Low-stock alert at', 'Unit', 'Price (₹)', 'Stock value (₹)', 'Status']
  const lines = rows.map((r) => {
    const stock = r.stock == null ? null : Number(r.stock)
    const status = !r.tracked ? 'Not tracked' : stock! <= 0 ? 'Out of stock' : stock! <= r.low_stock_at ? 'Low' : 'In stock'
    return [r.title, r.label ?? '', r.sku, stock ?? '', r.low_stock_at, r.unit, (Number(r.price_paise) / 100).toFixed(2), stock && stock > 0 ? ((stock * Number(r.price_paise)) / 100).toFixed(2) : '0.00', status].map(cell).join(',')
  })
  return `﻿${[head.join(','), ...lines].join('\r\n')}\r\n`
}
