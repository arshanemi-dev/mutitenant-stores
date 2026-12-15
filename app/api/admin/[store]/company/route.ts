import { body, route } from '@/lib/server/api'
import { adminCtx, type StoreCtx } from '@/lib/server/adminRoute'
import { updateOwnAddress } from '@/lib/server/repos/users'
import { addressSchema } from '@/lib/shared/schemas'

/** The seller changes their company address (used on new bills and the store's About / footer). */
export const PATCH = route<StoreCtx>(async (req, ctx) => {
  const { db, store } = await adminCtx(ctx)
  await updateOwnAddress(db, store.admin_id, await body(req, addressSchema))
  return { ok: true }
})
