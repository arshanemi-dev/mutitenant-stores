import { ApiError, route } from '@/lib/server/api'
import { getDb } from '@/lib/server/db'
import { requireMaster } from '@/lib/server/auth/guards'
import { getStoreById } from '@/lib/server/repos/stores'
import { confirmUpload, receiveUpload } from '@/lib/server/storage'

type Ctx = { params: Promise<{ id: string; ticket: string }> }

async function ctxOf({ params }: Ctx) {
  await requireMaster()
  const { id, ticket } = await params
  const store = await getStoreById(id)
  if (!store) throw new ApiError(404, 'Store not found')
  return { db: await getDb(), store, ticket }
}

/** Step 2 (own disk): the file bytes. */
export const PUT = route<Ctx>(async (req, ctx) => {
  const { db, store, ticket } = await ctxOf(ctx)
  return receiveUpload(db, store, ticket, req.body)
})

/** Step 2 (R2): the browser already sent the file to the bucket — finish it here. */
export const POST = route<Ctx>(async (_req, ctx) => {
  const { db, store, ticket } = await ctxOf(ctx)
  return confirmUpload(db, store, ticket)
})
