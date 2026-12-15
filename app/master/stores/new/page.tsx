import Link from 'next/link'
import { ArrowLeft } from 'lucide-react'
import { getDb } from '@/lib/server/db'
import { env } from '@/lib/server/env'
import { listAdmins } from '@/lib/server/repos/users'
import { listPlans } from '@/lib/server/repos/subscriptions'
import { PageHeader, Notice } from '@/components/ui/Card'
import { Button } from '@/components/ui/Button'
import { NewStoreForm } from './NewStoreForm'

export const metadata = { title: 'New store' }

export default async function NewStorePage({ searchParams }: { searchParams: Promise<{ adminId?: string }> }) {
  const { adminId } = await searchParams
  const db = await getDb()
  const [admins, plans] = await Promise.all([listAdmins(db), listPlans(db)])
  const today = new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10)
  return (
    <>
      <PageHeader back={<Link href="/master/stores" className="inline-flex items-center gap-1 text-sm text-zinc-500 hover:text-zinc-900"><ArrowLeft className="size-4" /> Stores</Link>}
        title="New store" description="Pick the admin, the store address and a plan. The store goes live when the admin has accepted the invite." />
      {admins.length === 0 ? (
        <Notice title="Create an admin first" action={<Button size="sm" href="/master/admins/new">New admin</Button>}>A store always belongs to an admin.</Notice>
      ) : (
        <NewStoreForm
          admins={admins.map((a: any) => ({ id: a.id, label: `${a.name} — ${a.company_name}`, status: a.status, full: !!a.max_stores && a.stores >= a.max_stores }))}
          plans={plans.map((p) => ({ id: p.id, name: p.name, period: p.billing_period, pricePaise: Number(p.price_paise), maxProducts: p.max_products }))}
          domain={env.PLATFORM_DOMAIN} today={today} adminId={adminId}
        />
      )}
    </>
  )
}
