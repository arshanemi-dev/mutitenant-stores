import { redirect } from 'next/navigation'
import { Store } from 'lucide-react'
import { pageAdmin } from '@/lib/server/auth/guards'
import { storeHostOfRequest } from '@/lib/server/auth/panelHost'
import { listStoresForAdmin, resolveStoreByHost } from '@/lib/server/repos/stores'
import { AuthShell } from '@/components/panel/AuthShell'
import { EmptyState } from '@/components/ui/Card'

export default async function AdminHome() {
  const user = await pageAdmin()
  const stores = await listStoresForAdmin(user.id)
  // On a store's own address, open that store (login there only lets its owner in).
  const host = await storeHostOfRequest()
  const here = host ? await resolveStoreByHost(host) : null
  const pick = (here && stores.find((s) => s.id === here.id)) ?? stores[0]
  if (pick) redirect(`/admin/${pick.slug}`)
  return (
    <AuthShell>
      <EmptyState icon={<Store className="size-5" />} title="Your store is being set up" description="The platform team will create your store and plan. You’ll see it here as soon as it’s ready." />
    </AuthShell>
  )
}
