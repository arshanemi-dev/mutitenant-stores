import { z } from 'zod'
import { body, route } from '@/lib/server/api'
import { adminCtx, type StoreCtx } from '@/lib/server/adminRoute'
import { voidPayment } from '@/lib/server/repos/accounts'

export const PATCH = route<StoreCtx<{ id: string }>>(async (req, ctx) => {
  const { db, user, store, params } = await adminCtx(ctx)
  const { reason } = await body(req, z.object({ action: z.literal('void'), reason: z.string().trim().min(3).max(200) }))
  await voidPayment(db, store.id, params.id, reason, user.id)
  return { ok: true }
})
