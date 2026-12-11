import { body, route } from '@/lib/server/api'
import { getDb } from '@/lib/server/db'
import { orderCtx } from '@/lib/server/storefrontOrders'
import { confirmOpenOrder } from '@/lib/server/repos/quotes'
import { confirmOrderSchema } from '@/lib/shared/schemas'

/** The buyer confirms their open order with the version they saw. */
export const POST = route<{ params: Promise<{ id: string }> }>(async (req, { params }) => {
  const { ctx, customer } = await orderCtx()
  const { id } = await params
  return confirmOpenOrder(await getDb(), ctx, customer, id, await body(req, confirmOrderSchema))
})
