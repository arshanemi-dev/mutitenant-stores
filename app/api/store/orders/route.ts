import { body, route } from '@/lib/server/api'
import { getDb } from '@/lib/server/db'
import { orderCtx } from '@/lib/server/storefrontOrders'
import { startOpenOrder } from '@/lib/server/repos/quotes'
import { quoteShareUrl } from '@/lib/server/repos/orders'
import { rateLimit } from '@/lib/server/security/limits'
import { startOrderSchema } from '@/lib/shared/schemas'

/** "Share" on the cart: the cart becomes the buyer's open order (or joins the one they have). */
export const POST = route(async (req) => {
  const { ctx, customer } = await orderCtx()
  const input = await body(req, startOrderSchema)
  const db = await getDb()
  await rateLimit(db, `order-start:${customer.id}`, 30, 3600, 'Too many orders in a short time. Please wait a little.')
  const r = await startOpenOrder(db, ctx, customer, input)
  return { ...r, shareUrl: await quoteShareUrl(db, ctx.store, r.orderId) }
})
