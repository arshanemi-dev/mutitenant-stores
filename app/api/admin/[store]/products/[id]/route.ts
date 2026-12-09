import { body, route } from '@/lib/server/api'
import { adminCtx, type StoreCtx } from '@/lib/server/adminRoute'
import { getProductForEditor, saveProduct } from '@/lib/server/repos/products'
import { productSchema } from '@/lib/shared/schemas'

export const PUT = route<StoreCtx<{ id: string }>>(async (req, ctx) => {
  const { db, user, store, params } = await adminCtx(ctx)
  await saveProduct(db, store.id, params.id, await body(req, productSchema), user.id)
  const p = await getProductForEditor(db, store.id, params.id)
  return { ok: true, updatedAt: p?.product.updated_at }
})
