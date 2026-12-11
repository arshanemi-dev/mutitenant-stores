import { ApiError, body, route } from '@/lib/server/api'
import { getDb } from '@/lib/server/db'
import { requireMaster } from '@/lib/server/auth/guards'
import { getStoreById } from '@/lib/server/repos/stores'
import { saveSettings, settingsPatchSchema } from '@/lib/server/repos/settings'

/** The master admin can change every setting a store owner can (store details, theme & layout, bills). */
export const PATCH = route<{ params: Promise<{ id: string }> }>(async (req, { params }) => {
  const user = await requireMaster()
  const { id } = await params
  const store = await getStoreById(id)
  if (!store) throw new ApiError(404, 'Store not found')
  await saveSettings(await getDb(), store, await body(req, settingsPatchSchema), user.id, 'master')
  return { ok: true }
})
