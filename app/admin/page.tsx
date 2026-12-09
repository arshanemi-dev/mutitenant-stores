import { redirect } from 'next/navigation'
import { Store } from 'lucide-react'
import { pageAdmin } from '@/lib/server/auth/guards'
import { listStoresForAdmin } from '@/lib/server/repos/stores'
import { AuthShell } from '@/components/panel/AuthShell'
import { EmptyState } from '@/components/ui/Card'

export default async function AdminHome() {
  const user = await pageAdmin()
  const stores = await listStoresForAdmin(user.id)
  if (stores.length) redirect(`/admin/${stores[0].slug}`)
  return (
    <AuthShell>
      <EmptyState icon={<Store className="size-5" />} title="Your store is being set up" description="The platform team will create your store and plan. You’ll see it here as soon as it’s ready." />
    </AuthShell>
  )
}
