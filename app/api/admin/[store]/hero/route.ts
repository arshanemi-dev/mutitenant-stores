import { route } from '@/lib/server/api'
import { adminCtx, type StoreCtx } from '@/lib/server/adminRoute'
import { removeHero } from '@/lib/server/storage'

/** Removes the home page hero photo (the hero then shows the theme colour). */
export const DELETE = route<StoreCtx>(async (_req, ctx) => {
  const { db, store } = await adminCtx(ctx)
  await removeHero(db, store.id)
  return { ok: true }
})
