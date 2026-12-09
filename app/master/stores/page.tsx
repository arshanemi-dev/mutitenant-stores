import Link from 'next/link'
import { ExternalLink, Plus, Store } from 'lucide-react'
import { getDb } from '@/lib/server/db'
import { storeUrl } from '@/lib/server/env'
import { listStores } from '@/lib/server/repos/platform'
import { formatDate } from '@/lib/shared/text'
import { Button } from '@/components/ui/Button'
import { Card, EmptyState, PageHeader } from '@/components/ui/Card'
import { Badge, StatusBadge } from '@/components/ui/Badge'
import { Table, Td, Th, Tr } from '@/components/ui/Table'
import { SearchBox } from '@/components/ui/SearchBox'
import { Meter, formatBytes } from '@/components/ui/Meter'

export const metadata = { title: 'Stores' }

export default async function StoresPage({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const { q } = await searchParams
  const stores = await listStores(await getDb(), { search: q })
  return (
    <>
      <PageHeader title="Stores" description="Every store, its plan, product usage and storage." actions={<Button href="/master/stores/new" icon={<Plus className="size-4" />}>New store</Button>} />
      <Card>
        <div className="flex items-center justify-between gap-3 border-b border-zinc-100 px-5 py-3"><SearchBox placeholder="Search stores or companies" /></div>
        {stores.length === 0 ? (
          <EmptyState icon={<Store className="size-5" />} title={q ? 'No store matches' : 'No stores yet'} action={!q && <Button href="/master/stores/new">New store</Button>} />
        ) : (
          <Table>
            <thead><tr><Th>Store</Th><Th>Admin</Th><Th>Plan</Th><Th>Products</Th><Th>Storage</Th><Th>Status</Th></tr></thead>
            <tbody>
              {stores.map((s: any) => (
                <Tr key={s.id}>
                  <Td>
                    <Link href={`/master/stores/${s.id}`} className="block font-medium text-zinc-900 hover:underline">{s.name}</Link>
                    {s.host && <a href={storeUrl(s.host)} target="_blank" className="inline-flex items-center gap-1 text-xs text-zinc-500 hover:text-indigo-600">{s.host} <ExternalLink className="size-3" /></a>}
                  </Td>
                  <Td><span className="block text-zinc-800">{s.admin_name}</span><span className="text-xs text-zinc-500">{s.company_name}</span></Td>
                  <Td>
                    {s.plan_name ? <><span className="block text-zinc-800">{s.plan_name}</span><span className="text-xs text-zinc-500">until {formatDate(s.ends_at)}</span></> : <span className="text-zinc-400">No plan</span>}
                    {s.payment_status && s.payment_status !== 'paid' && <Badge tone="red" className="ml-0 mt-1">{s.payment_status === 'unpaid' ? 'Unpaid' : 'Part paid'}</Badge>}
                  </Td>
                  <Td className="w-40"><Meter value={s.products} max={s.max_products ?? 0} detail={`${s.products} / ${s.max_products ?? 0}`} /></Td>
                  <Td className="w-44"><Meter value={Number(s.used_bytes)} max={Number(s.storage_quota_bytes)} detail={`${formatBytes(Number(s.used_bytes))} · ${s.storage_mode === 'r2' ? 'R2' : 'Own'}`} /></Td>
                  <Td><StatusBadge status={s.status} /></Td>
                </Tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>
    </>
  )
}
