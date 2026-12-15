import { z } from 'zod'
import { body, route } from '@/lib/server/api'
import { adminCtx, type StoreCtx } from '@/lib/server/adminRoute'
import { createCategory, listCategories, reorderCategories } from '@/lib/server/repos/categories'
import { categorySchema } from '@/lib/shared/schemas'

export const GET = route<StoreCtx>(async (_req, ctx) => {
  const { db, store } = await adminCtx(ctx)
  return { categories: await listCategories(db, store.id) }
})

/** Add a category (same name twice returns the existing one). */
export const POST = route<StoreCtx>(async (req, ctx) => {
  const { db, user, store } = await adminCtx(ctx)
  const { name } = await body(req, categorySchema)
  return { category: await createCategory(db, store.id, name, user.id) }
})

/** New order of all categories (chips and sections on the store follow it). */
export const PATCH = route<StoreCtx>(async (req, ctx) => {
  const { db, store } = await adminCtx(ctx)
  const { ids } = await body(req, z.object({ ids: z.array(z.uuid()).max(200) }))
  await reorderCategories(db, store.id, ids)
  return { ok: true }
})
