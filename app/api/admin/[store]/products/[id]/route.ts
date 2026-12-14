import { body, route } from '@/lib/server/api'
import { adminCtx, type StoreCtx } from '@/lib/server/adminRoute'
import { ApiError } from '@/lib/server/api'
import { getProductForEditor, saveProduct, toEditorInitial } from '@/lib/server/repos/products'
import { productSchema } from '@/lib/shared/schemas'

/** One product in editor form — used to copy it into a new product. */
export const GET = route<StoreCtx<{ id: string }>>(async (_req, ctx) => {
  const { db, store, params } = await adminCtx(ctx)
  const data = await getProductForEditor(db, store.id, params.id)
  if (!data) throw new ApiError(404, 'Product not found')
  return toEditorInitial(data)
})

export const PUT = route<StoreCtx<{ id: string }>>(async (req, ctx) => {
  const { db, user, store, params } = await adminCtx(ctx)
  await saveProduct(db, store.id, params.id, await body(req, productSchema), user.id)
  const p = await getProductForEditor(db, store.id, params.id)
  return { ok: true, updatedAt: p?.product.updated_at }
})
