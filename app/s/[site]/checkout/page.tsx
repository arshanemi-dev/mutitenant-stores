import { notFound } from 'next/navigation'
import { getDb } from '@/lib/server/db'
import { getStorefront, isOpenForOrders } from '@/lib/server/repos/stores'
import { currentCustomer } from '@/lib/server/storefront'
import { getAddresses } from '@/lib/server/repos/customers'
import { StoreClosed } from '@/components/store/StoreClosed'
import { CheckoutView } from './CheckoutView'

export const metadata = { title: 'Checkout' }

export default async function Checkout({ params }: { params: Promise<{ site: string }> }) {
  const sf = await getStorefront(decodeURIComponent((await params).site))
  if (!sf) notFound()
  if (!isOpenForOrders(sf.store)) return <StoreClosed name={sf.store.name} status={sf.store.status} />
  const c = await currentCustomer(sf.store.id)
  const addr = c ? await getAddresses(await getDb(), sf.store.id, c.id) : null
  return (
    <CheckoutView
      customer={c ? { mobile: c.mobile, email: c.email, name: c.name, companyName: c.company_name ?? '', gstin: c.gstin ?? '', billing: addr?.billing ?? null, shipping: addr?.shipping ?? null } : null}
      sellerState={sf.company.stateCode}
    />
  )
}
