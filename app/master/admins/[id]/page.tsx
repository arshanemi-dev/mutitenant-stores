import Link from 'next/link'
import { notFound } from 'next/navigation'
import { ArrowLeft, CheckCircle2, CircleDashed, Plus, Store } from 'lucide-react'
import { getDb } from '@/lib/server/db'
import { getAdmin } from '@/lib/server/repos/users'
import { listStores } from '@/lib/server/repos/platform'
import { formatDate } from '@/lib/shared/text'
import { Button } from '@/components/ui/Button'
import { Card, CardHeader, EmptyState, PageHeader } from '@/components/ui/Card'
import { StatusBadge } from '@/components/ui/Badge'
import { AdminForm } from '../AdminForm'
import { AdminActions, StoreLimit } from './AdminActions'

export default async function AdminDetail({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const db = await getDb()
  const a = await getAdmin(db, id)
  if (!a) notFound()
  const stores = await listStores(db, { adminId: id })
  const full = !!a.max_stores && stores.length >= a.max_stores
  const check = (ok: boolean, label: string) => (
    <span className={`inline-flex items-center gap-1.5 text-[13px] ${ok ? 'text-emerald-700' : 'text-zinc-500'}`}>
      {ok ? <CheckCircle2 className="size-4" /> : <CircleDashed className="size-4" />} {label} {ok ? 'verified' : 'not verified'}
    </span>
  )
  return (
    <>
      <PageHeader
        back={<Link href="/master/admins" className="inline-flex items-center gap-1 text-sm text-zinc-500 hover:text-zinc-900"><ArrowLeft className="size-4" /> Admins</Link>}
        title={<span className="flex items-center gap-3">{a.name} <StatusBadge status={a.status} /></span>}
        description={<span className="flex flex-wrap gap-x-5 gap-y-1">{check(!!a.mobile_verified_at, 'Mobile')}{check(!!a.email_verified_at, 'Email')}<span className="text-[13px]">Added {formatDate(a.created_at)}</span></span>}
        actions={<AdminActions id={a.id} status={a.status} />}
      />
      <div className="grid gap-6 xl:grid-cols-[1fr_380px]">
        <AdminForm adminId={a.id} initial={{ name: a.name, mobile: a.mobile ?? '', email: a.email, companyName: a.company_name, gstin: a.gstin ?? '', pan: a.pan ?? '', address1: a.address1, address2: a.address2 ?? '', city: a.city, stateCode: a.state_code, pincode: a.pincode }} />
        <Card className="h-fit">
          <CardHeader title="Stores" action={full
            ? <span className="text-xs font-medium text-amber-700">Store limit reached</span>
            : <Button size="sm" variant="outline" href={`/master/stores/new?adminId=${a.id}`} icon={<Plus className="size-4" />}>New store</Button>} />
          <StoreLimit id={a.id} maxStores={a.max_stores ?? null} count={stores.length} />
          {stores.length === 0 ? <EmptyState icon={<Store className="size-5" />} title="No store yet" description="Create a store and pick a plan for it." /> : (
            <ul className="divide-y divide-zinc-100">
              {stores.map((s: any) => (
                <li key={s.id}>
                  <Link href={`/master/stores/${s.id}`} className="flex items-center justify-between gap-3 px-5 py-3.5 hover:bg-zinc-50">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium text-zinc-900">{s.name}</p>
                      <p className="truncate text-xs text-zinc-500">{s.host} · {s.plan_name ?? 'No plan'}</p>
                    </div>
                    <StatusBadge status={s.status} />
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </>
  )
}
