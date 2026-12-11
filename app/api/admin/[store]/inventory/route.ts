import { body, route } from '@/lib/server/api'
import { adminCtx, type StoreCtx } from '@/lib/server/adminRoute'
import { adjustStock } from '@/lib/server/repos/inventory'
import { stockAdjustSchema } from '@/lib/shared/schemas'

/** Add / remove / set stock with a reason (always logged). */
export const POST = route<StoreCtx>(async (req, ctx) => {
  const { db, user, store } = await adminCtx(ctx)
  return adjustStock(db, store.id, user.id, await body(req, stockAdjustSchema))
})
