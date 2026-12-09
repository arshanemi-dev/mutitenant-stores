import { Check, Package, Sparkles } from 'lucide-react'
import { pageStoreAdmin } from '@/lib/server/auth/guards'
import { getDb } from '@/lib/server/db'
import { listPlans, planUsage } from '@/lib/server/repos/subscriptions'
import { storageUsage } from '@/lib/server/storage'
import { formatINR } from '@/lib/shared/money'
import { formatDate } from '@/lib/shared/text'
import { PERIOD_LABEL } from '@/lib/shared/periods'
import { Card, CardBody, CardHeader, PageHeader } from '@/components/ui/Card'
import { Badge, StatusBadge } from '@/components/ui/Badge'
import { Meter, formatBytes } from '@/components/ui/Meter'
import { Table, Td, Th, Tr } from '@/components/ui/Table'
import { PlanRequest } from './PlanRequest'

export const metadata = { title: 'My plan' }

export default async function MyPlan({ params }: { params: Promise<{ store: string }> }) {
  const { store: slug } = await params
  const { store } = await pageStoreAdmin(slug)
  const db = await getDb()
  const [usage, plans, storage, subs, [request]] = await Promise.all([
    planUsage(db, store.id), listPlans(db), storageUsage(db, store),
    db.query<any>('select * from store_subscriptions where store_id = $1 and status <> $2 order by starts_at desc limit 12', [store.id, 'cancelled']),
    db.query<any>(`select r.*, p.name as plan_name from plan_change_requests r left join platform_plans p on p.id = r.wanted_plan_id where r.store_id = $1 and r.status = 'open'`, [store.id]),
  ])
  const sub = usage.sub
  return (
    <>
      <PageHeader title="My plan" description="Your plan sets how many products can be live at the same time." />
      <div className="grid gap-6 xl:grid-cols-3">
        <Card className="xl:col-span-2">
          <CardBody className="flex flex-col gap-6 sm:flex-row sm:items-start sm:justify-between">
            <div>
              <div className="flex items-center gap-2"><span className="grid size-10 place-items-center rounded-xl bg-indigo-50 text-indigo-600"><Sparkles className="size-5" /></span>{sub && <StatusBadge status={sub.status} />}</div>
              <h2 className="mt-4 text-2xl font-semibold tracking-tight">{sub?.plan_name ?? 'No plan'}</h2>
              {sub && <p className="mt-1 text-sm text-zinc-500">{formatDate(sub.starts_at)} – {formatDate(sub.ends_at)}{usage.daysLeft !== null && sub.status === 'active' ? ` · ${usage.daysLeft} days left` : ''}</p>}
              {usage.scheduled && <p className="mt-3 text-sm text-sky-700">Next: {usage.scheduled.plan_name} from {formatDate(usage.scheduled.starts_at)}</p>}
            </div>
            <div className="flex flex-col items-start gap-2 sm:items-end">
              {request ? <Badge tone="amber" dot>Request sent: {request.kind === 'renew' ? 'renew' : `change to ${request.plan_name}`}</Badge> : <PlanRequest storeSlug={store.slug} kind="renew" label="Ask to renew" />}
              <p className="max-w-56 text-xs text-zinc-500 sm:text-right">The platform team renews plans and records payments. You’ll get reminders 7, 3 and 1 day before the end.</p>
            </div>
          </CardBody>
          <div className="grid gap-6 border-t border-zinc-100 p-5 sm:grid-cols-2">
            <Meter value={usage.used} max={usage.limit} label="Products live" detail={`${usage.used} of ${usage.limit}`} />
            <Meter value={storage.usedBytes} max={storage.quotaBytes} label={store.storage_mode === 'r2' ? 'Photo storage (cloud)' : 'Photo storage'} detail={`${formatBytes(storage.usedBytes)} of ${formatBytes(storage.quotaBytes)}`} />
          </div>
        </Card>
        <Card>
          <CardHeader title="How the limit works" />
          <CardBody className="space-y-2.5 text-sm text-zinc-600">
            <p className="flex gap-2"><Check className="mt-0.5 size-4 shrink-0 text-emerald-500" /> One product counts once, however many colours and sizes it has.</p>
            <p className="flex gap-2"><Check className="mt-0.5 size-4 shrink-0 text-emerald-500" /> Archived products don’t count. Archive old ones to make room.</p>
            <p className="flex gap-2"><Check className="mt-0.5 size-4 shrink-0 text-emerald-500" /> On a smaller plan nothing is deleted: extra products are archived and come back when you upgrade.</p>
          </CardBody>
        </Card>
      </div>
      <h2 className="mb-4 mt-10 text-lg font-semibold">Plans</h2>
      <div className="grid gap-5 md:grid-cols-3">
        {plans.filter((p) => p.is_public).map((p) => {
          const current = sub?.plan_id === p.id
          return (
            <Card key={p.id} className={`flex flex-col p-6 ${current ? 'ring-2 ring-indigo-500' : ''}`}>
              <div className="flex items-center justify-between"><p className="text-sm font-semibold text-indigo-600">{PERIOD_LABEL[p.billing_period]}</p>{current && <Badge tone="indigo">Current</Badge>}</div>
              <h3 className="mt-1 text-lg font-semibold">{p.name}</h3>
              <p className="mt-4 text-3xl font-semibold tracking-tight tabular-nums">{formatINR(Number(p.price_paise), { decimals: false })}<span className="ml-1 text-sm font-normal text-zinc-500">{p.price_includes_gst ? 'incl. GST' : '+ GST'}</span></p>
              <p className="mt-4 flex items-center gap-2 rounded-xl bg-zinc-50 px-3 py-2.5 text-sm"><Package className="size-4 text-zinc-500" /> <b>{p.max_products}</b> products live</p>
              <ul className="mt-4 flex-1 space-y-2">{p.features.map((f) => <li key={f} className="flex gap-2 text-sm text-zinc-600"><Check className="mt-0.5 size-4 shrink-0 text-emerald-500" />{f}</li>)}</ul>
              {!current && !request && <div className="mt-6"><PlanRequest storeSlug={store.slug} kind="change" planId={p.id} label={`Ask for ${p.name}`} full /></div>}
            </Card>
          )
        })}
      </div>
      <Card className="mt-8">
        <CardHeader title="Plan history" />
        <Table>
          <thead><tr><Th>Plan</Th><Th>Period</Th><Th align="right">Amount</Th><Th>Payment</Th><Th>Status</Th></tr></thead>
          <tbody>{subs.map((s: any) => (
            <Tr key={s.id}>
              <Td className="font-medium text-zinc-900">{s.plan_name}<span className="block text-xs font-normal text-zinc-500">{s.max_products} products</span></Td>
              <Td>{formatDate(s.starts_at)} – {formatDate(s.ends_at)}</Td>
              <Td align="right">{formatINR(Number(s.price_paise) - Number(s.discount_paise))}</Td>
              <Td><StatusBadge status={s.payment_status} /></Td>
              <Td><StatusBadge status={s.status} /></Td>
            </Tr>
          ))}</tbody>
        </Table>
      </Card>
    </>
  )
}
