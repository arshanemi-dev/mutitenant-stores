import { body, route } from '@/lib/server/api'
import { adminCtx, type StoreCtx } from '@/lib/server/adminRoute'
import { createProduct } from '@/lib/server/repos/products'
import { productSchema } from '@/lib/shared/schemas'

export const POST = route<StoreCtx>(async (req, ctx) => {
  const { db, user, store } = await adminCtx(ctx)
  return { id: await createProduct(db, store.id, await body(req, productSchema), user.id) }
})
