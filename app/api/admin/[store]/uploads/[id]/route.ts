import { route } from '@/lib/server/api'
import { adminCtx, type StoreCtx } from '@/lib/server/adminRoute'
import { receiveUpload } from '@/lib/server/storage'

/** Step 2: the file bytes. They are checked, turned into WebP sizes (EXIF removed) and saved. */
export const PUT = route<StoreCtx<{ id: string }>>(async (req, ctx) => {
  const { db, store, params } = await adminCtx(ctx)
  return receiveUpload(db, store, params.id, req.body)
})
