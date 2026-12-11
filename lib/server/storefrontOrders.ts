import 'server-only'
import { ApiError } from './api'
import { apiStorefront, requireCustomer } from './storefront'
import { isOpenForOrders } from './repos/stores'

/** Store + logged-in customer for the order APIs. The store must be taking orders. */
export async function orderCtx() {
  const sf = await apiStorefront()
  if (!isOpenForOrders(sf.store)) throw new ApiError(409, 'This store is not taking orders right now.')
  const customer = await requireCustomer(sf.store.id)
  return { ctx: { store: sf.store, settings: sf.settings, company: sf.company }, customer, sf }
}
