import Link from 'next/link'
import { ExternalLink, Plus, Store } from 'lucide-react'
import { getDb } from '@/lib/server/db'
import { storeUrl } from '@/lib/server/env'
import { listStores } from '@/lib/server/repos/platform'
import { listPlans } from '@/lib/server/repos/subscriptions'
import { cn } from '@/lib/shared/cn'
import { formatDate } from '@/lib/shared/text'
import { Button } from '@/components/ui/Button'
import { Card, EmptyState, PageHeader } from '@/components/ui/Card'
import { Badge, StatusBadge } from '@/components/ui/Badge'
import { Table, Td, Th, Tr } from '@/components/ui/Table'
import { SearchBox } from '@/components/ui/SearchBox'
import { Meter, formatBytes } from '@/components/ui/Meter'
import { SubscriptionActions } from './[id]/StoreActions'

export const metadata = { title: 'Stores' }

type Row = Awaited<ReturnType<typeof listStores>>[number]
const DAY = 86_400_000
const running = (s: Row) => s.sub_status === 'active' || s.sub_status === 'grace'
const daysLeft = (s: Row) => (s.ends_at ? Math.ceil((new Date(s.ends_at).getTime() - Date.now()) / DAY) : null)

// Filter tabs: what the master usually needs to act on.
const FILTERS: Array<{ key: string; label: string; test: (s: Row) => boolean; tone?: string }> = [
  { key: 'all', label: 'All', test: () => true },
  { key: 'active', label: 'Active', test: (s) => s.sub_status === 'active' && s.status !== 'suspended' },
  { key: 'expiring7', label: 'Ends in 7 days', test: (s) => s.sub_status === 'active' && !s.has_scheduled && (daysLeft(s) ?? 99) <= 7, tone: 'amber' },
  { key: 'expiring30', label: 'Ends in 30 days', test: (s) => s.sub_status === 'active' && !s.has_scheduled && (daysLeft(s) ?? 99) <= 30 },
  { key: 'grace', label: 'In grace', test: (s) => s.sub_status === 'grace', tone: 'amber' },
  { key: 'expired', label: 'Expired / no plan', test: (s) => !running(s), tone: 'red' },
  { key: 'unpaid', label: 'Unpaid', test: (s) => !!s.payment_status && s.payment_status !== 'paid', tone: 'red' },
  { key: 'full', label: 'At product limit', test: (s) => running(s) && s.max_products > 0 && s.products >= s.max_products },
  { key: 'suspended', label: 'Suspended', test: (s) => s.status === 'suspended' },
]

export default async function StoresPage({ searchParams }: { searchParams: Promise<{ q?: string; f?: string }> }) {
  const { q, f = 'all' } = await searchParams
  const db = await getDb()
  const [all, plans] = await Promise.all([listStores(db, { search: q }), listPlans(db)])
  const filter = FILTERS.find((x) => x.key === f) ?? FILTERS[0]
  const stores = all.filter(filter.test)
  const planOpts = plans.map((p) => ({ id: p.id, name: p.name, maxProducts: p.max_products, pricePaise: Number(p.price_paise) }))
  const href = (key: string) => `/master/stores?${new URLSearchParams({ ...(q ? { q } : {}), ...(key !== 'all' ? { f: key } : {}) })}`

  return (
    <>
      <PageHeader title="Stores" description="Every store, its plan, product usage and storage. Renew or activate plans right from the list." actions={<Button href="/master/stores/new" icon={<Plus className="size-4" />}>New store</Button>} />
      <Card>
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-100 px-5 py-3"><SearchBox placeholder="Search stores or companies" /></div>
        <nav aria-label="Filter stores" className="flex gap-1.5 overflow-x-auto border-b border-zinc-100 px-5 py-2.5 no-scrollbar">
          {FILTERS.map((x) => {
            const n = all.filter(x.test).length
            const on = x.key === filter.key
            if (!n && x.key !== 'all' && !on) return null
            return (
              <Link key={x.key} href={href(x.key)} aria-current={on ? 'page' : undefined}
                className={cn('inline-flex shrink-0 items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium transition',
                  on ? 'border-indigo-600 bg-indigo-600 text-white' : 'border-zinc-200 text-zinc-600 hover:border-zinc-300 hover:text-zinc-900')}>
                {x.label}
                <span className={cn('rounded-full px-1.5 tabular-nums', on ? 'bg-white/20' : x.tone === 'red' ? 'bg-rose-100 text-rose-700' : x.tone === 'amber' ? 'bg-amber-100 text-amber-800' : 'bg-zinc-100')}>{n}</span>
              </Link>
            )
          })}
        </nav>
        {stores.length === 0 ? (
          <EmptyState icon={<Store className="size-5" />} title={q || filter.key !== 'all' ? 'No store matches' : 'No stores yet'} action={!q && filter.key === 'all' && <Button href="/master/stores/new">New store</Button>} />
        ) : (
          <Table>
            <thead><tr><Th>Store</Th><Th>Admin</Th><Th>Plan</Th><Th>Products</Th><Th>Storage</Th><Th>Status</Th><Th /></tr></thead>
            <tbody>
              {stores.map((s) => {
                const left = daysLeft(s)
                return (
                  <Tr key={s.id}>
                    <Td>
                      <Link href={`/master/stores/${s.id}`} className="block font-medium text-zinc-900 hover:underline">{s.name}</Link>
                      {s.host && <a href={storeUrl(s.host)} target="_blank" className="inline-flex items-center gap-1 text-xs text-zinc-500 hover:text-indigo-600">{s.host} <ExternalLink className="size-3" /></a>}
                    </Td>
                    <Td><span className="block text-zinc-800">{s.admin_name}</span><span className="text-xs text-zinc-500">{s.company_name}</span></Td>
                    <Td>
                      {s.plan_name ? <>
                        <span className="block text-zinc-800">{s.plan_name}</span>
                        <span className={cn('text-xs', running(s) && left !== null && left <= 7 ? 'font-medium text-amber-700' : 'text-zinc-500')}>
                          {running(s) ? (left !== null && left >= 0 ? `${left} day${left === 1 ? '' : 's'} left · ` : '') : 'ended '}{formatDate(s.ends_at)}
                        </span>
                      </> : <span className="text-zinc-400">No plan</span>}
                      {s.has_scheduled && <Badge tone="blue" className="ml-0 mt-1">Renewal scheduled</Badge>}
                      {s.payment_status && s.payment_status !== 'paid' && <Badge tone="red" className="ml-0 mt-1">{s.payment_status === 'unpaid' ? 'Unpaid' : 'Part paid'}</Badge>}
                    </Td>
                    <Td className="w-40"><Meter value={s.products} max={s.max_products ?? 0} detail={`${s.products} / ${s.max_products ?? 0}`} /></Td>
                    <Td className="w-44"><Meter value={Number(s.used_bytes)} max={Number(s.storage_quota_bytes)} detail={`${formatBytes(Number(s.used_bytes))} · ${s.storage_mode === 'r2' ? 'R2' : 'Own'}`} /></Td>
                    <Td><StatusBadge status={s.status} /></Td>
                    <Td align="right">
                      {s.status !== 'suspended' && planOpts.length > 0 && (
                        <SubscriptionActions compact storeId={s.id} plans={planOpts} hasRunning={running(s)} scheduled={!!s.has_scheduled} currentPlanId={s.plan_id} />
                      )}
                    </Td>
                  </Tr>
                )
              })}
            </tbody>
          </Table>
        )}
      </Card>
    </>
  )
}
