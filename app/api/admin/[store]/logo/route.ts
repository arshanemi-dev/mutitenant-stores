import { route } from '@/lib/server/api'
import { adminCtx, type StoreCtx } from '@/lib/server/adminRoute'
import { removeLogo } from '@/lib/server/storage'

export const DELETE = route<StoreCtx>(async (_req, ctx) => {
  const { db, store } = await adminCtx(ctx)
  await removeLogo(db, store.id)
  return { ok: true }
})
