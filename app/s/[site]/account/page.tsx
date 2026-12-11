import { notFound, redirect } from 'next/navigation'
import { getDb } from '@/lib/server/db'
import { getStorefront } from '@/lib/server/repos/stores'
import { currentCustomer } from '@/lib/server/storefront'
import { getAddresses } from '@/lib/server/repos/customers'
import { AccountForm } from './AccountForm'

export const metadata = { title: 'My details' }

export default async function Account({ params }: { params: Promise<{ site: string }> }) {
  const sf = await getStorefront(decodeURIComponent((await params).site))
  if (!sf) notFound()
  const c = await currentCustomer(sf.store.id)
  if (!c) redirect('/login?next=/account')
  const addr = await getAddresses(await getDb(), sf.store.id, c.id)
  return (
    <AccountForm
      login={{ mobile: c.mobile, email: c.email }}
      seller={sf.company.companyName}
      initial={{ companyName: c.company_name ?? '', contactName: c.name ?? '', gstin: c.gstin ?? '', email: c.email ?? '', billing: addr.billing, shipping: addr.shipping }}
    />
  )
}
