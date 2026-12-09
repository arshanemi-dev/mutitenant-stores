import { z } from 'zod'
import { body, route } from '@/lib/server/api'
import { adminCtx, type StoreCtx } from '@/lib/server/adminRoute'
import { requestPlanChange } from '@/lib/server/repos/platform'

const schema = z.object({ kind: z.enum(['renew', 'change']), planId: z.uuid().optional(), message: z.string().trim().max(500).optional() })

export const POST = route<StoreCtx>(async (req, ctx) => {
  const { db, user, store } = await adminCtx(ctx)
  await requestPlanChange(db, store.id, user.id, await body(req, schema))
  return { ok: true }
})
