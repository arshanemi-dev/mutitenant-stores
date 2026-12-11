import { route } from '@/lib/server/api'
import { adminCtx, type StoreCtx } from '@/lib/server/adminRoute'
import { inventoryCsv } from '@/lib/server/repos/inventory'

export const GET = route<StoreCtx>(async (_req, ctx) => {
  const { db, store } = await adminCtx(ctx)
  const day = new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10)
  return new Response(await inventoryCsv(db, store.id), {
    headers: { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="stock-${store.slug}-${day}.csv"`, 'Cache-Control': 'private, no-store' },
  })
})
