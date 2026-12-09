import { z } from 'zod'
import { body, route } from '@/lib/server/api'
import { adminCtx, type StoreCtx } from '@/lib/server/adminRoute'
import { reorderImages } from '@/lib/server/storage'

const schema = z.object({ galleryId: z.uuid(), ids: z.array(z.uuid()).min(1).max(5) })

export const POST = route<StoreCtx>(async (req, ctx) => {
  const { db, store } = await adminCtx(ctx)
  const input = await body(req, schema)
  await reorderImages(db, store.id, input.galleryId, input.ids)
  return { ok: true }
})
