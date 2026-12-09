import { z } from 'zod'
import { body, route } from '@/lib/server/api'
import { adminCtx, type StoreCtx } from '@/lib/server/adminRoute'
import { setArchived } from '@/lib/server/repos/products'

const schema = z.object({ action: z.enum(['archive', 'restore']), ids: z.array(z.uuid()).min(1).max(200) })

export const POST = route<StoreCtx>(async (req, ctx) => {
  const { db, user, store } = await adminCtx(ctx)
  const input = await body(req, schema)
  return setArchived(db, store.id, input.ids, input.action === 'archive', user.id)
})
