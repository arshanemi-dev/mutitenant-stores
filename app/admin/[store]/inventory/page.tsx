import Link from 'next/link'
import { AlertTriangle, Boxes, Download, IndianRupee, Layers, PackageX } from 'lucide-react'
import { pageStoreAdmin } from '@/lib/server/auth/guards'
import { getDb } from '@/lib/server/db'
import { inventorySummary, listInventory, type InventoryFilter } from '@/lib/server/repos/inventory'
import { formatINR } from '@/lib/shared/money'
import { formatDate } from '@/lib/shared/text'
import { Card, EmptyState, PageHeader, Stat } from '@/components/ui/Card'
import { Badge } from '@/components/ui/Badge'
import { Pagination, Table, Td, Th, Tr } from '@/components/ui/Table'
import { FilterTabs, SearchBox } from '@/components/ui/SearchBox'
import { buttonClass } from '@/components/ui/Button'
import { StockActions } from './StockActions'

export const metadata = { title: 'Inventory' }

export default async function InventoryPage({ params, searchParams }: { params: Promise<{ store: string }>; searchParams: Promise<{ q?: string; filter?: string; page?: string }> }) {
  const { store: slug } = await params
  const sp = await searchParams
  const { store } = await pageStoreAdmin(slug)
  const db = await getDb()
  const filter = (['low', 'out', 'untracked'].includes(sp.filter ?? '') ? sp.filter : 'all') as InventoryFilter
  const [sum, list] = await Promise.all([inventorySummary(db, store.id), listInventory(db, store.id, { search: sp.q, filter, page: Number(sp.page) || 1 })])
  const base = `/admin/${store.slug}`
  return (
    <>
      <PageHeader title="Inventory" description="Stock of every colour and size. Orders take stock when the buyer confirms; cancelled orders put it back. Every change is logged."
        actions={<a href={`/api/admin/${store.slug}/inventory/export`} className={buttonClass('outline')}><Download className="size-4" /> Download CSV</a>} />
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Stat label="Items" value={sum.items} sub={`${sum.units.toLocaleString('en-IN')} units in stock`} icon={<Layers className="size-5" />} />
        <Stat label="Stock value" value={formatINR(sum.valuePaise, { decimals: false })} sub="At your selling price" icon={<IndianRupee className="size-5" />} tone="emerald" />
        <Stat label="Low stock" value={sum.low} sub="At or below the alert level" icon={<AlertTriangle className="size-5" />} tone="amber" href={`${base}/inventory?filter=low`} />
        <Stat label="Out of stock" value={sum.outOfStock} sub={sum.untracked ? `${sum.untracked} not tracked` : 'Shown as out of stock in the store'} icon={<PackageX className="size-5" />} tone="rose" href={`${base}/inventory?filter=out`} />
      </div>
      <Card className="mt-6">
        <div className="flex flex-col gap-3 border-b border-zinc-100 px-5 py-3 sm:flex-row sm:items-center sm:justify-between">
          <FilterTabs param="filter" options={[{ value: '', label: 'All' }, { value: 'low', label: 'Low', count: sum.low }, { value: 'out', label: 'Out of stock', count: sum.outOfStock }, { value: 'untracked', label: 'Not tracked', count: sum.untracked }]} />
          <SearchBox placeholder="Product, colour, size or SKU" />
        </div>
        {list.rows.length === 0 ? (
          <EmptyState icon={<Boxes className="size-5" />} title={sp.q || filter !== 'all' ? 'Nothing here' : 'No products yet'} description={sp.q ? 'Try another search.' : filter === 'out' ? 'Everything is in stock.' : undefined} />
        ) : (
          <>
            <Table>
              <thead><tr><Th>Item</Th><Th align="right">Stock</Th><Th align="right">In open orders</Th><Th align="right">Price</Th><Th align="right">Value</Th><Th>Last change</Th><Th align="right"> </Th></tr></thead>
              <tbody>
                {list.rows.map((r) => {
                  const out = r.tracked && (r.stock ?? 0) <= 0
                  const low = r.tracked && !out && (r.stock ?? 0) <= r.low_stock_at
                  return (
                    <Tr key={`${r.product_id}:${r.node_id}`}>
                      <Td>
                        <Link href={`${base}/products/${r.product_id}`} className="flex items-center gap-3">
                          <span className="size-11 shrink-0 overflow-hidden rounded-lg bg-zinc-100 ring-1 ring-zinc-200">{r.image && <img src={r.image} alt="" className="size-full object-cover" loading="lazy" />}</span>
                          <span className="min-w-0">
                            <span className="block max-w-xs truncate font-medium text-zinc-900 hover:underline">{r.title}</span>
                            <span className="block truncate text-xs text-zinc-500">{r.label ?? 'No options'} · <span className="font-mono">{r.sku}</span>{!r.is_active && ' · hidden'}{r.status !== 'active' && ' · draft'}</span>
                          </span>
                        </Link>
                      </Td>
                      <Td align="right">
                        {r.tracked ? <span className={`text-base font-semibold ${out ? 'text-rose-600' : low ? 'text-amber-700' : 'text-zinc-900'}`}>{r.stock}</span> : <span className="text-zinc-400">—</span>}
                        <span className="block">{!r.tracked ? <Badge>Not tracked</Badge> : out ? <Badge tone="red">Out</Badge> : low ? <Badge tone="amber">Low · alert at {r.low_stock_at}</Badge> : null}</span>
                      </Td>
                      <Td align="right">{r.in_open_orders ? <span className="font-medium text-indigo-600">{r.in_open_orders}</span> : <span className="text-zinc-400">0</span>}</Td>
                      <Td align="right">{formatINR(r.price_paise, { decimals: false })}</Td>
                      <Td align="right">{r.tracked && (r.stock ?? 0) > 0 ? formatINR((r.stock ?? 0) * r.price_paise, { decimals: false }) : '—'}</Td>
                      <Td className="whitespace-nowrap text-zinc-500">{r.last_move_at ? formatDate(r.last_move_at) : '—'}</Td>
                      <Td align="right"><StockActions storeSlug={store.slug} item={{ productId: r.product_id, nodeId: r.node_id, name: `${r.title}${r.label ? ` · ${r.label}` : ''}`, stock: r.stock, tracked: r.tracked, unit: r.unit }} /></Td>
                    </Tr>
                  )
                })}
              </tbody>
            </Table>
            <Pagination page={list.page} pageSize={list.pageSize} total={list.total} basePath={`${base}/inventory`} params={{ q: sp.q, filter: sp.filter }} />
          </>
        )}
      </Card>
    </>
  )
}
