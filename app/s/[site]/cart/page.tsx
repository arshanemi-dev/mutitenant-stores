import { notFound } from 'next/navigation'
import { getStorefront, isOpenForOrders } from '@/lib/server/repos/stores'
import { StoreClosed } from '@/components/store/StoreClosed'
import { CartView } from './CartView'

export const metadata = { title: 'Cart' }

export default async function CartPage({ params }: { params: Promise<{ site: string }> }) {
  const sf = await getStorefront(decodeURIComponent((await params).site))
  if (!sf) notFound()
  if (!isOpenForOrders(sf.store)) return <StoreClosed name={sf.store.name} status={sf.store.status} />
  return <CartView />
}
