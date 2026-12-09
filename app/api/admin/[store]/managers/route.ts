import { body, clientIp, route } from '@/lib/server/api'
import { adminCtx, type StoreCtx } from '@/lib/server/adminRoute'
import { addManager } from '@/lib/server/repos/settings'
import { managerSchema } from '@/lib/shared/schemas'

export const POST = route<StoreCtx>(async (req, ctx) => {
  const { db, user, store } = await adminCtx(ctx)
  return addManager(db, store, await body(req, managerSchema), clientIp(req), user.id)
})
