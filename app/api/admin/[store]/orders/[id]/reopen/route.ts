import { route } from '@/lib/server/api'
import { adminCtx, type StoreCtx } from '@/lib/server/adminRoute'
import { reopenOrder } from '@/lib/server/repos/orders'

/** A placed order with no bill goes back to "open" so it can be changed. */
export const POST = route<StoreCtx<{ id: string }>>(async (_req, ctx) => {
  const { db, user, store, params } = await adminCtx(ctx)
  await reopenOrder(db, store.id, params.id, user.id)
  return { ok: true }
})
