import { Package, Plus, Tags } from 'lucide-react'
import { pageStoreAdmin } from '@/lib/server/auth/guards'
import { getDb } from '@/lib/server/db'
import { listProductsAdmin } from '@/lib/server/repos/products'
import { planUsage } from '@/lib/server/repos/subscriptions'
import { Card, EmptyState, Notice, PageHeader } from '@/components/ui/Card'
import { Button } from '@/components/ui/Button'
import { Pagination } from '@/components/ui/Table'
import { FilterTabs, SearchBox } from '@/components/ui/SearchBox'
import { Meter } from '@/components/ui/Meter'
import { ProductTable } from './ProductTable'

export const metadata = { title: 'Products' }

export default async function ProductsPage({ params, searchParams }: { params: Promise<{ store: string }>; searchParams: Promise<{ q?: string; status?: string; page?: string }> }) {
  const { store: slug } = await params
  const sp = await searchParams
  const { store } = await pageStoreAdmin(slug)
  const db = await getDb()
  const [list, usage] = await Promise.all([listProductsAdmin(db, store.id, { search: sp.q, status: sp.status, page: Number(sp.page) || 1 }), planUsage(db, store.id)])
  const base = `/admin/${store.slug}`
  return (
    <>
      <PageHeader title="Products" description="Your catalog. Each product can have colours and sizes, a price at every level, and up to 5 photos per colour."
        actions={<><Button variant="outline" href={`${base}/products/categories`} icon={<Tags className="size-4" />}>Categories</Button><Button href={usage.canAdd ? `${base}/products/new` : undefined} disabled={!usage.canAdd} icon={<Plus className="size-4" />} title={usage.reason ?? undefined}>Add product</Button></>}>
        <div className="mt-4 max-w-sm"><Meter value={usage.used} max={usage.limit} label="Plan limit" detail={`${usage.used} of ${usage.limit} products`} /></div>
      </PageHeader>
      {!usage.canAdd && usage.reason && <Notice className="mb-6" tone={usage.used >= usage.limit ? 'amber' : 'red'} title="You can’t add products right now" action={<Button size="sm" variant="outline" href={`${base}/plan`}>See plans</Button>}>{usage.reason}</Notice>}
      <Card>
        <div className="flex flex-col gap-3 border-b border-zinc-100 px-5 py-3 sm:flex-row sm:items-center sm:justify-between">
          <FilterTabs options={[{ value: '', label: 'All' }, { value: 'active', label: 'Live' }, { value: 'draft', label: 'Draft' }, { value: 'archived', label: 'Archived' }]} />
          <SearchBox placeholder="Search title or SKU" />
        </div>
        {list.rows.length === 0 ? (
          <EmptyState icon={<Package className="size-5" />} title={sp.q || sp.status ? 'No products match' : 'Add your first product'} description={sp.q ? 'Try another search.' : 'Add a title, price, colours and sizes, then photos for each colour.'}
            action={!sp.q && !sp.status && usage.canAdd && <Button href={`${base}/products/new`}>Add product</Button>} />
        ) : (
          <>
            <ProductTable storeSlug={store.slug} rows={list.rows.map((r: any) => ({ id: r.id, sku: r.sku, title: r.title, status: r.status, archivedReason: r.archived_reason, thumb: r.thumb, stock: r.stock, variants: r.variants, priceMin: r.priceMin, priceMax: r.priceMax, colors: r.colors, lowStockAt: r.low_stock_at, updatedAt: r.updated_at }))} />
            <Pagination page={list.page} pageSize={list.pageSize} total={list.total} basePath={`${base}/products`} params={{ q: sp.q, status: sp.status }} />
          </>
        )}
      </Card>
    </>
  )
}
