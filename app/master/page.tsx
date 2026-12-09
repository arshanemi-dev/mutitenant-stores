import Link from 'next/link'
import { AlertTriangle, ArrowRight, CalendarClock, IndianRupee, Store, TrendingUp, Users } from 'lucide-react'
import { getDb } from '@/lib/server/db'
import { masterDashboard } from '@/lib/server/repos/platform'
import { formatINR } from '@/lib/shared/money'
import { formatDate } from '@/lib/shared/text'
import { daysLeft } from '@/lib/shared/periods'
import { Button } from '@/components/ui/Button'
import { Card, CardHeader, EmptyState, PageHeader, Stat } from '@/components/ui/Card'
import { Badge, StatusBadge } from '@/components/ui/Badge'

export const metadata = { title: 'Dashboard' }

export default async function MasterHome() {
  const { kpi, expiring, recentPayments, requests } = await masterDashboard(await getDb())
  return (
    <>
      <PageHeader title="Platform overview" description="Admins, stores, plans and payments at a glance."
        actions={<><Button variant="outline" href="/master/admins/new">New admin</Button><Button href="/master/stores/new" icon={<Store className="size-4" />}>New store</Button></>} />
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Stat label="Live stores" value={`${kpi.live} / ${kpi.stores}`} sub={kpi.attention ? `${kpi.attention} need attention` : 'All stores healthy'} icon={<Store className="size-5" />} href="/master/stores" />
        <Stat label="Admins" value={kpi.admins} sub={kpi.invited ? `${kpi.invited} invite pending` : 'All invites accepted'} icon={<Users className="size-5" />} tone="sky" href="/master/admins" />
        <Stat label="Collected this month" value={formatINR(Number(kpi.month_paise), { decimals: false })} sub={`${formatINR(Math.max(0, Number(kpi.due_paise)), { decimals: false })} still due`} icon={<IndianRupee className="size-5" />} tone="emerald" />
        <Stat label="Monthly recurring" value={formatINR(Number(kpi.mrr_paise), { decimals: false })} sub="From active plans" icon={<TrendingUp className="size-5" />} tone="amber" />
      </div>
      <div className="mt-6 grid gap-6 xl:grid-cols-3">
        <Card className="xl:col-span-2">
          <CardHeader title="Plans ending soon" description="Renew before the end date to keep the store live." action={<Link href="/master/stores" className="text-sm font-medium text-indigo-600 hover:text-indigo-500">All stores</Link>} />
          {expiring.length === 0 ? <EmptyState icon={<CalendarClock className="size-5" />} title="Nothing ending in the next 10 days" /> : (
            <ul className="divide-y divide-zinc-100">
              {expiring.map((s: any) => {
                const left = daysLeft(new Date(s.ends_at))
                return (
                  <li key={s.id}>
                    <Link href={`/master/stores/${s.id}`} className="flex items-center justify-between gap-4 px-5 py-3.5 hover:bg-zinc-50">
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium text-zinc-900">{s.name}</p>
                        <p className="text-xs text-zinc-500">{s.plan_name} · ends {formatDate(s.ends_at)}</p>
                      </div>
                      {s.status === 'grace' ? <Badge tone="red" dot>Grace — pauses {formatDate(s.grace_ends_at)}</Badge> : <Badge tone={left <= 3 ? 'red' : 'amber'} dot>{left <= 0 ? 'Ends today' : `${left} days left`}</Badge>}
                    </Link>
                  </li>
                )
              })}
            </ul>
          )}
        </Card>
        <Card>
          <CardHeader title="Plan requests" description="Admins asking to renew or change plan." />
          {requests.length === 0 ? <EmptyState title="No open requests" /> : (
            <ul className="divide-y divide-zinc-100">
              {requests.map((r: any) => (
                <li key={r.id}>
                  <Link href={`/master/stores/${r.store_id}`} className="flex items-start gap-3 px-5 py-3.5 hover:bg-zinc-50">
                    <AlertTriangle className="mt-0.5 size-4 shrink-0 text-amber-500" />
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-medium text-zinc-900">{r.store_name}</p>
                      <p className="text-xs text-zinc-500">{r.kind === 'renew' ? 'Renew' : 'Change'}{r.plan_name ? ` → ${r.plan_name}` : ''} · {formatDate(r.created_at)}</p>
                      {r.message && <p className="mt-1 line-clamp-2 text-xs text-zinc-600">“{r.message}”</p>}
                    </div>
                    <ArrowRight className="size-4 text-zinc-300" />
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
      <Card className="mt-6">
        <CardHeader title="Recent plan payments" />
        {recentPayments.length === 0 ? <EmptyState title="No payments yet" /> : (
          <ul className="divide-y divide-zinc-100">
            {recentPayments.map((p: any) => (
              <li key={p.id} className="flex items-center justify-between gap-4 px-5 py-3">
                <div>
                  <Link href={`/master/stores/${p.store_id}`} className="text-sm font-medium text-zinc-900 hover:underline">{p.store_name}</Link>
                  <p className="text-xs text-zinc-500">{p.mode.toUpperCase()}{p.reference ? ` · ${p.reference}` : ''} · {formatDate(p.received_on)}</p>
                </div>
                <div className="flex items-center gap-3">
                  {p.status === 'void' && <StatusBadge status="void" />}
                  <span className="text-sm font-semibold tabular-nums">{formatINR(Number(p.amount_paise))}</span>
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </>
  )
}
