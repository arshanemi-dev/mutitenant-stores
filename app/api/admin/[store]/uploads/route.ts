import { z } from 'zod'
import { body, route } from '@/lib/server/api'
import { adminCtx, type StoreCtx } from '@/lib/server/adminRoute'
import { createUploadTicket } from '@/lib/server/storage'
import { rateLimit } from '@/lib/server/security/limits'

const schema = z.object({
  kind: z.enum(['product_image', 'logo', 'hero']), productId: z.uuid().optional(), galleryId: z.uuid().optional(),
  bytes: z.number().int().min(1), contentType: z.string().max(60),
})

/** Step 1 of an upload: checks count, size and space, and holds the space for 15 minutes. */
export const POST = route<StoreCtx>(async (req, ctx) => {
  const { db, user, store } = await adminCtx(ctx)
  await rateLimit(db, `upload:${user.id}`, 120, 3600, 'Too many uploads. Please wait a little.')
  return createUploadTicket(db, store, await body(req, schema))
})
