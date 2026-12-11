import { body, route } from '@/lib/server/api'
import { getDb } from '@/lib/server/db'
import { orderCtx } from '@/lib/server/storefrontOrders'
import { changeOpenOrderItem } from '@/lib/server/repos/quotes'
import { rateLimit } from '@/lib/server/security/limits'
import { openOrderItemSchema } from '@/lib/shared/schemas'

/** Add / change / remove one product in the buyer's open order. Returns the order, or null when it became empty. */
export const POST = route(async (req) => {
  const { ctx, customer } = await orderCtx()
  const { mode, ...item } = await body(req, openOrderItemSchema)
  const db = await getDb()
  await rateLimit(db, `order-item:${customer.id}`, 600, 3600, 'Too many changes in a short time. Please wait a little.')
  return { order: await changeOpenOrderItem(db, ctx, customer, item, mode) }
})
