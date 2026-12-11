import { notFound, redirect } from 'next/navigation'
import { getDb } from '@/lib/server/db'
import { getStorefront, isOpenForOrders } from '@/lib/server/repos/stores'
import { currentCustomer } from '@/lib/server/storefront'
import { openOrderSummary } from '@/lib/server/repos/quotes'
import { StoreClosed } from '@/components/store/StoreClosed'
import { CartView } from './CartView'

export const metadata = { title: 'Cart' }

export default async function CartPage({ params }: { params: Promise<{ site: string }> }) {
  const sf = await getStorefront(decodeURIComponent((await params).site))
  if (!sf) notFound()
  if (!isOpenForOrders(sf.store)) return <StoreClosed name={sf.store.name} status={sf.store.status} />
  const customer = await currentCustomer(sf.store.id)
  // With an open order, the cart IS that order.
  const open = customer ? await openOrderSummary(await getDb(), sf.store.id, customer.id) : null
  if (open) redirect(`/orders/${open.id}`)
  return <CartView loggedIn={!!customer} />
}
