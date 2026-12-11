import { route } from '@/lib/server/api'
import { adminCtx, type StoreCtx } from '@/lib/server/adminRoute'
import { listInventory } from '@/lib/server/repos/inventory'

/** Search live products (each colour/size) to add to a quotation. */
export const GET = route<StoreCtx>(async (req, ctx) => {
  const { db, store } = await adminCtx(ctx)
  const q = req.nextUrl.searchParams.get('q')?.trim().slice(0, 60) ?? ''
  const r = await listInventory(db, store.id, { search: q || undefined, pageSize: 20, activeOnly: true })
  return { items: r.rows.map((i) => ({ productId: i.product_id, nodeId: i.node_id, title: i.title, label: i.label, sku: i.sku, pricePaise: i.price_paise, gstRate: Number(i.gst_rate), stock: i.stock, image: i.image })) }
})
