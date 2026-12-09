import { route } from '@/lib/server/api'
import { adminCtx, type StoreCtx } from '@/lib/server/adminRoute'
import { deleteProductImage } from '@/lib/server/storage'

export const DELETE = route<StoreCtx<{ id: string }>>(async (_req, ctx) => {
  const { db, store, params } = await adminCtx(ctx)
  await deleteProductImage(db, store.id, params.id)
  return { ok: true }
})
