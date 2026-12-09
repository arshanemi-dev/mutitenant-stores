import { body, route } from '@/lib/server/api'
import { adminCtx, type StoreCtx } from '@/lib/server/adminRoute'
import { createCustomer } from '@/lib/server/repos/customers'
import { customerSchema } from '@/lib/shared/schemas'

export const POST = route<StoreCtx>(async (req, ctx) => {
  const { db, user, store } = await adminCtx(ctx)
  return { id: await createCustomer(db, store.id, await body(req, customerSchema), user.id) }
})
