import { z } from 'zod'
import { body, route } from '@/lib/server/api'
import { getDb } from '@/lib/server/db'
import { apiStorefront, requireCustomer } from '@/lib/server/storefront'
import { setWishlisted, wishlistIds } from '@/lib/server/repos/wishlist'

const schema = z.object({ productId: z.uuid(), on: z.boolean() })

/** The logged-in buyer's saved product ids. */
export const GET = route(async () => {
  const { store } = await apiStorefront()
  const c = await requireCustomer(store.id)
  return { ids: await wishlistIds(await getDb(), store.id, c.id) }
})

/** Save (on: true) or remove (on: false) one product. */
export const POST = route(async (req) => {
  const { store } = await apiStorefront()
  const c = await requireCustomer(store.id)
  const input = await body(req, schema)
  const db = await getDb()
  await setWishlisted(db, store.id, c.id, input.productId, input.on)
  return { ok: true, on: input.on }
})
