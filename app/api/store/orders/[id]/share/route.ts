import { ApiError, route } from '@/lib/server/api'
import { getDb } from '@/lib/server/db'
import { orderCtx } from '@/lib/server/storefrontOrders'
import { notifyTeam, quoteShareUrl } from '@/lib/server/repos/orders'
import { rateLimit } from '@/lib/server/security/limits'

/** The buyer shares (again): returns the quotation link and tells the seller about this version (once per version). */
export const POST = route<{ params: Promise<{ id: string }> }>(async (_req, { params }) => {
  const { ctx, customer } = await orderCtx()
  const { id } = await params
  const db = await getDb()
  const [o] = await db.query<{ status: string }>('select status from orders where store_id = $1 and id = $2 and customer_id = $3', [ctx.store.id, id, customer.id])
  if (!o) throw new ApiError(404, 'Order not found')
  await rateLimit(db, `order-share:${customer.id}`, 60, 3600)
  if (o.status === 'pending') await notifyTeam(db, ctx.store, id, 'quote_updated').catch(() => undefined)
  return { shareUrl: await quoteShareUrl(db, ctx.store, id) }
})
