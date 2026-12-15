import Link from 'next/link'
import { notFound } from 'next/navigation'
import { ArrowLeft, ExternalLink, Globe, Palette } from 'lucide-react'
import { getDb } from '@/lib/server/db'
import { env, storeUrl } from '@/lib/server/env'
import { r2Configured } from '@/lib/server/storage'
import { getStoreDetail } from '@/lib/server/repos/platform'
import { listPlans, planUsage } from '@/lib/server/repos/subscriptions'
import { getStoreSettings } from '@/lib/server/repos/stores'
import { LAYOUTS } from '@/lib/shared/theme'
import { Button } from '@/components/ui/Button'
import { formatINR } from '@/lib/shared/money'
import { formatDate } from '@/lib/shared/text'
import { daysLeft } from '@/lib/shared/periods'
import { Card, CardBody, CardHeader, EmptyState, Notice, PageHeader } from '@/components/ui/Card'
import { Badge, StatusBadge } from '@/components/ui/Badge'
import { Table, Td, Th, Tr } from '@/components/ui/Table'
import { Meter, formatBytes } from '@/components/ui/Meter'
import { PaymentActions, RequestActions, StorageSettings, SubscriptionActions } from './StoreActions'
import { Domains } from './Domains'
import { OwnSupabase } from './OwnSupabase'
import { openOwnSupabase } from '@/lib/server/storage/sellerSupabase'
import { vercelConfigured } from '@/lib/server/domains'

export default async function StoreDetail({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const db = await getDb()
  const d = await getStoreDetail(db, id)
  if (!d) notFound()
  const [plans, usage, [admin]] = await Promise.all([listPlans(db), planUsage(db, id), db.query<any>('select u.id, u.name, p.company_name from platform_users u join admin_profiles p on p.user_id = u.id where u.id = $1', [d.store.admin_id])])
  const s = d.store
  const own = openOwnSupabase(s.own_supabase_enc)
  const look = await getStoreSettings(db, s)
  const sub = usage.sub
  const host = d.domains.find((x: any) => x.is_primary)?.host
  const paidFor = (subId: string) => d.payments.filter((p: any) => p.subscription_id === subId && p.status === 'recorded').reduce((t: number, p: any) => t + Number(p.amount_paise), 0)
  const planOptions = plans.map((p) => ({ id: p.id, name: p.name, maxProducts: p.max_products, pricePaise: Number(p.price_paise) }))
  return (
    <>
      <PageHeader
        back={<Link href="/master/stores" className="inline-flex items-center gap-1 text-sm text-zinc-500 hover:text-zinc-900"><ArrowLeft className="size-4" /> Stores</Link>}
        title={<span className="flex items-center gap-3">{s.name} <StatusBadge status={s.status} /></span>}
        description={<span className="flex flex-wrap items-center gap-x-4 gap-y-1">
          <Link href={`/master/admins/${admin.id}`} className="hover:underline">{admin.name} · {admin.company_name}</Link>
          {host && <a href={storeUrl(host)} target="_blank" className="inline-flex items-center gap-1 text-indigo-600 hover:underline">{host} <ExternalLink className="size-3.5" /></a>}
        </span>}
        actions={<><Button variant="outline" href={`/master/stores/${id}/settings`} icon={<Palette className="size-4" />}>Store settings · {LAYOUTS.find((l) => l.key === look.theme.layout)?.name.split(' · ')[0]}</Button><SubscriptionActions storeId={id} plans={planOptions} hasRunning={!!sub && ['active', 'grace'].includes(sub.status)} scheduled={!!usage.scheduled} /></>}
      />
      {s.status === 'grace' && <Notice tone="amber" className="mb-6" title="Plan ended — grace period">New products are blocked. The store pauses on {sub?.grace_ends_at ? formatDate(sub.grace_ends_at) : 'soon'} unless renewed.</Notice>}
      {s.status === 'paused' && <Notice tone="red" className="mb-6" title="Store is paused">{s.pause_reason === 'plan_expired' ? 'The plan ended. Renew to open the store again — all data is safe.' : 'Paused by the platform.'}</Notice>}
      {s.status === 'draft' && <Notice tone="blue" className="mb-6" title="Store is in draft">It goes live when the admin is active and the plan has started.</Notice>}

      <div className="grid gap-6 xl:grid-cols-3">
        <Card className="xl:col-span-2">
          <CardHeader title="Current plan" />
          <CardBody>
            {!sub ? <p className="text-sm text-zinc-500">No plan yet.</p> : (
              <div className="grid gap-6 sm:grid-cols-3">
                <div>
                  <p className="text-xs font-medium uppercase tracking-wide text-zinc-500">Plan</p>
                  <p className="mt-1 text-lg font-semibold">{sub.plan_name}</p>
                  <p className="text-sm text-zinc-500">{formatINR(Number(sub.price_paise) - Number(sub.discount_paise))}{Number(sub.discount_paise) > 0 && ` (after ${formatINR(Number(sub.discount_paise))} off)`}</p>
                </div>
                <div>
                  <p className="text-xs font-medium uppercase tracking-wide text-zinc-500">Period</p>
                  <p className="mt-1 text-sm font-medium">{formatDate(sub.starts_at)} – {formatDate(sub.ends_at)}</p>
                  <p className="text-sm text-zinc-500">{['active'].includes(sub.status) ? `${daysLeft(new Date(sub.ends_at))} days left` : <StatusBadge status={sub.status} />}</p>
                </div>
                <div>
                  <p className="text-xs font-medium uppercase tracking-wide text-zinc-500">Payment</p>
                  <p className="mt-1"><StatusBadge status={sub.payment_status} /></p>
                  <p className="mt-1 text-sm text-zinc-500">{formatINR(paidFor(sub.id))} received{sub.due_on && sub.payment_status !== 'paid' ? ` · due ${formatDate(sub.due_on)}` : ''}</p>
                </div>
              </div>
            )}
            {usage.scheduled && <p className="mt-5 rounded-lg bg-sky-50 px-3 py-2 text-sm text-sky-800">Renewal scheduled: <b>{usage.scheduled.plan_name}</b> from {formatDate(usage.scheduled.starts_at)}.</p>}
            <Meter className="mt-6" value={usage.used} max={usage.limit} label="Products live" detail={`${usage.used} of ${usage.limit}${usage.override ? ' (exact limit set by you)' : usage.extra ? ` (incl. ${usage.extra} extra)` : ''}`} />
          </CardBody>
        </Card>
        <Card>
          <CardHeader title="Storage & limits" />
          <CardBody className="space-y-5">
            <Meter value={d.usage.usedBytes} max={d.usage.quotaBytes} label={s.storage_mode === 'r2' ? 'Platform R2' : s.storage_mode === 'own_supabase' ? 'Seller’s Supabase' : 'Own storage'} detail={`${formatBytes(d.usage.usedBytes)} of ${formatBytes(d.usage.quotaBytes)}`} />
            <StorageSettings storeId={id} mode={s.storage_mode} quotaGb={Number(s.storage_quota_bytes) / 1024 ** 3} extra={s.extra_product_slots} productLimit={s.product_limit ?? null} planLimit={usage.planLimit} used={usage.used} suspended={s.status === 'suspended'}
              r2Ready={r2Configured()} r2Folder={`${env.R2_BUCKET ?? 'bucket'}/${s.admin_id}/${s.id}/`} />
          </CardBody>
        </Card>
      </div>

      <Card className="mt-6">
        <CardHeader title="Plan history and payments" action={sub && <PaymentActions storeId={id} subs={d.subs.filter((x: any) => x.status !== 'cancelled').map((x: any) => ({ id: x.id, label: `${x.plan_name} · ${formatDate(x.starts_at)}`, duePaise: Number(x.price_paise) - Number(x.discount_paise) - paidFor(x.id) }))} />} />
        <Table>
          <thead><tr><Th>Plan</Th><Th>Period</Th><Th align="right">Amount</Th><Th align="right">Received</Th><Th>Payment</Th><Th>Status</Th></tr></thead>
          <tbody>
            {d.subs.map((x: any) => (
              <Tr key={x.id}>
                <Td className="font-medium text-zinc-900">{x.plan_name}<span className="block text-xs font-normal text-zinc-500">{x.max_products} products</span></Td>
                <Td>{formatDate(x.starts_at)} – {formatDate(x.ends_at)}</Td>
                <Td align="right">{formatINR(Number(x.price_paise) - Number(x.discount_paise))}</Td>
                <Td align="right">{formatINR(paidFor(x.id))}</Td>
                <Td><StatusBadge status={x.payment_status} /></Td>
                <Td><StatusBadge status={x.status} /></Td>
              </Tr>
            ))}
          </tbody>
        </Table>
        {d.payments.length > 0 && (
          <div className="border-t border-zinc-100">
            <p className="px-5 pb-1 pt-4 text-xs font-semibold uppercase tracking-wide text-zinc-500">Payments received</p>
            <ul className="divide-y divide-zinc-100">
              {d.payments.map((p: any) => (
                <li key={p.id} className="flex items-center justify-between gap-3 px-5 py-3 text-sm">
                  <span>{formatDate(p.received_on)} · {p.mode.toUpperCase()}{p.reference ? ` · ${p.reference}` : ''}{p.status === 'void' && <span className="ml-2 text-xs text-zinc-500">(void: {p.void_reason})</span>}</span>
                  <span className="flex items-center gap-3"><span className={`font-semibold tabular-nums ${p.status === 'void' ? 'text-zinc-400 line-through' : ''}`}>{formatINR(Number(p.amount_paise))}</span>{p.status === 'recorded' && <RequestActions storeId={id} voidPaymentId={p.id} />}</span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </Card>

      <div className="mt-6 grid gap-6 xl:grid-cols-2">
        <Card>
          <CardHeader title="Domains" description="The seller’s own domain can open this store too, e.g. shop.sellerbrand.com." />
          <Domains storeId={id} vercelAuto={vercelConfigured()} domains={d.domains.map((x: any) => ({
            id: x.id, host: x.host, kind: x.kind, status: x.status, isPrimary: x.is_primary, records: x.verification?.records ?? [],
            mode: x.verification?.mode ?? null, lastError: x.last_error, lastChecked: x.last_checked_at ? new Date(x.last_checked_at).toISOString() : null,
          }))} />
        </Card>
        <Card>
          <CardHeader title="Seller’s own Supabase" description="Optional. The seller’s own project keeps this store’s photos (always max 1 GB)." />
          <OwnSupabase storeId={id} connected={s.storage_mode === 'own_supabase'} savedUrl={own?.url ?? null} hasDb={!!own?.dbUrl} checkedAt={s.own_supabase_checked_at ? new Date(s.own_supabase_checked_at).toISOString() : null} />
        </Card>
        <Card>
          <CardHeader title="Requests from the admin" />
          {d.requests.length === 0 ? <EmptyState title="No requests" /> : (
            <ul className="divide-y divide-zinc-100">
              {d.requests.map((r: any) => (
                <li key={r.id} className="flex items-start justify-between gap-3 px-5 py-3 text-sm">
                  <div>
                    <p className="font-medium">{r.kind === 'renew' ? 'Renew plan' : 'Change plan'}{r.plan_name ? ` → ${r.plan_name}` : ''}</p>
                    <p className="text-xs text-zinc-500">{formatDate(r.created_at, true)}{r.message ? ` · “${r.message}”` : ''}</p>
                  </div>
                  {r.status === 'open' ? <RequestActions storeId={id} requestId={r.id} /> : <StatusBadge status={r.status} />}
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </>
  )
}
