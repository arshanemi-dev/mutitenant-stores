import { after } from 'next/server'
import { ApiError, body, clientIp, route } from '@/lib/server/api'
import { getDb } from '@/lib/server/db'
import { apiStorefront, requireCustomer } from '@/lib/server/storefront'
import { notifyNewOrder, placeOrder } from '@/lib/server/repos/orders'
import { isOpenForOrders } from '@/lib/server/repos/stores'
import { rateLimit } from '@/lib/server/security/limits'
import { checkoutSchema } from '@/lib/shared/schemas'

export const POST = route(async (req) => {
  const { store, settings, company } = await apiStorefront()
  if (!isOpenForOrders(store)) throw new ApiError(409, 'This store is not taking orders right now.')
  const customer = await requireCustomer(store.id)
  const input = await body(req, checkoutSchema)
  const db = await getDb()
  await rateLimit(db, `checkout:${customer.id}`, 20, 3600, 'Too many orders in a short time. Please wait a little.')
  const r = await placeOrder(db, { store, settings, company, customerId: customer.id, mobile: customer.mobile }, input)
  // The bill goes to WhatsApp after the response, so the buyer doesn't wait for it.
  if (!r.repeated) after(() => notifyNewOrder(db, store, settings, r.orderId).catch((e) => console.error('[notify] order', e)))
  void clientIp
  return { orderId: r.orderId, orderNo: r.orderNo, totalPaise: r.totalPaise }
})
