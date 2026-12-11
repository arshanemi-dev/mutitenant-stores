import { z } from 'zod'
import { ApiError, body, route } from '@/lib/server/api'
import { getDb, isUniqueViolation } from '@/lib/server/db'
import { apiStorefront, requireCustomer } from '@/lib/server/storefront'
import { saveAddress } from '@/lib/server/repos/customers'
import { buyerSchema } from '@/lib/shared/schemas'

const schema = z.object({ buyer: buyerSchema })

/**
 * The buyer edits their OWN details (name, shop, GSTIN, email, addresses). The login mobile/email
 * can't be changed here, and nothing of the seller's company can be changed from the storefront.
 */
export const PATCH = route(async (req) => {
  const { store } = await apiStorefront()
  const c = await requireCustomer(store.id)
  const { buyer } = await body(req, schema)
  // A buyer who logs in by email keeps that email: it is their login.
  const email = c.mobile ? buyer.email ?? null : c.email
  const db = await getDb()
  try {
    await db.tx(async (q) => {
      await q.query(`update customers set name = $3, company_name = $4, gstin = $5, email = $6 where store_id = $1 and id = $2`,
        [store.id, c.id, buyer.contactName, buyer.companyName, buyer.gstin ?? null, email])
      await saveAddress(q, store.id, c.id, 'billing', buyer.billing)
      if (buyer.shipping) await saveAddress(q, store.id, c.id, 'shipping', buyer.shipping)
      else await q.query(`update customer_addresses set is_default = false where store_id = $1 and customer_id = $2 and kind = 'shipping'`, [store.id, c.id])
    })
  } catch (e) {
    if (isUniqueViolation(e)) throw new ApiError(409, 'Another account in this store already uses this email', 'duplicate', { 'buyer.email': 'Already used' })
    throw e
  }
  return { ok: true }
})
