import { body, route } from '@/lib/server/api'
import { adminCtx, type StoreCtx } from '@/lib/server/adminRoute'
import { changeOrderStatus } from '@/lib/server/repos/orders'
import { orderStatusSchema } from '@/lib/shared/schemas'

export const PATCH = route<StoreCtx<{ id: string }>>(async (req, ctx) => {
  const { db, user, store, params } = await adminCtx(ctx)
  const input = await body(req, orderStatusSchema)
  await changeOrderStatus(db, store.id, params.id, input.status, { type: 'admin', id: user.id }, input.note)
  return { ok: true }
})
