import { route } from '@/lib/server/api'
import { adminCtx, type StoreCtx } from '@/lib/server/adminRoute'
import { confirmUpload, receiveUpload } from '@/lib/server/storage'

/** Step 2: the file bytes. They are checked, turned into WebP sizes (EXIF removed) and saved. */
export const PUT = route<StoreCtx<{ id: string }>>(async (req, ctx) => {
  const { db, store, params } = await adminCtx(ctx)
  return receiveUpload(db, store, params.id, req.body)
})

/** R2 uploads: the browser already sent the file to the bucket — finish it here. */
export const POST = route<StoreCtx<{ id: string }>>(async (_req, ctx) => {
  const { db, store, params } = await adminCtx(ctx)
  return confirmUpload(db, store, params.id)
})
