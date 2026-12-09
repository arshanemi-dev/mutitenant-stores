import { body, route } from '@/lib/server/api'
import { adminCtx, type StoreCtx } from '@/lib/server/adminRoute'
import { saveSettings, settingsPatchSchema } from '@/lib/server/repos/settings'

export const PATCH = route<StoreCtx>(async (req, ctx) => {
  const { db, user, store } = await adminCtx(ctx)
  await saveSettings(db, store, await body(req, settingsPatchSchema), user.id)
  return { ok: true }
})
