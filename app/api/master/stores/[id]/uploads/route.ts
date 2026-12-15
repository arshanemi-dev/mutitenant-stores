import { z } from 'zod'
import { ApiError, body, route } from '@/lib/server/api'
import { getDb } from '@/lib/server/db'
import { requireMaster } from '@/lib/server/auth/guards'
import { getStoreById } from '@/lib/server/repos/stores'
import { createUploadTicket } from '@/lib/server/storage'
import { rateLimit } from '@/lib/server/security/limits'

// The master admin uploads a store's logo or home page hero (Master → Stores → Settings).
// Same checks as the seller's upload: size, type and the store's storage space.
const schema = z.object({ kind: z.enum(['logo', 'hero']), bytes: z.number().int().min(1), contentType: z.string().max(60) })

export const POST = route<{ params: Promise<{ id: string }> }>(async (req, { params }) => {
  const user = await requireMaster()
  const { id } = await params
  const store = await getStoreById(id)
  if (!store) throw new ApiError(404, 'Store not found')
  const db = await getDb()
  await rateLimit(db, `upload:${user.id}`, 120, 3600, 'Too many uploads. Please wait a little.')
  return createUploadTicket(db, store, await body(req, schema), `/api/master/stores/${id}/uploads`)
})
