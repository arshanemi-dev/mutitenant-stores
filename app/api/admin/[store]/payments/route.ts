import { body, route } from '@/lib/server/api'
import { adminCtx, type StoreCtx } from '@/lib/server/adminRoute'
import { recordPayment } from '@/lib/server/repos/accounts'
import { paymentSchema } from '@/lib/shared/schemas'

export const POST = route<StoreCtx>(async (req, ctx) => {
  const { db, user, store } = await adminCtx(ctx)
  return recordPayment(db, store.id, await body(req, paymentSchema), user.id)
})
