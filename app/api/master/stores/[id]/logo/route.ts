import { ApiError, route } from '@/lib/server/api'
import { getDb } from '@/lib/server/db'
import { requireMaster } from '@/lib/server/auth/guards'
import { getStoreById } from '@/lib/server/repos/stores'
import { removeLogo } from '@/lib/server/storage'

/** The master admin removes the store's logo. */
export const DELETE = route<{ params: Promise<{ id: string }> }>(async (_req, { params }) => {
  await requireMaster()
  const store = await getStoreById((await params).id)
  if (!store) throw new ApiError(404, 'Store not found')
  await removeLogo(await getDb(), store.id)
  return { ok: true }
})
