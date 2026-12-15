import { body, route } from '@/lib/server/api'
import { adminCtx, type StoreCtx } from '@/lib/server/adminRoute'
import { deleteCategory, renameCategory } from '@/lib/server/repos/categories'
import { categorySchema } from '@/lib/shared/schemas'

export const PATCH = route<StoreCtx<{ id: string }>>(async (req, ctx) => {
  const { db, user, store, params } = await adminCtx(ctx)
  const { name } = await body(req, categorySchema)
  await renameCategory(db, store.id, params.id, name, user.id)
  return { ok: true }
})

/** Deletes the category; its products stay. */
export const DELETE = route<StoreCtx<{ id: string }>>(async (_req, ctx) => {
  const { db, user, store, params } = await adminCtx(ctx)
  await deleteCategory(db, store.id, params.id, user.id)
  return { ok: true }
})
