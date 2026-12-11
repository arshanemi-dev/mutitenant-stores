import Link from 'next/link'
import { notFound } from 'next/navigation'
import { ArrowLeft } from 'lucide-react'
import { pageStoreAdmin } from '@/lib/server/auth/guards'
import { getDb } from '@/lib/server/db'
import { storeUrl } from '@/lib/server/env'
import { getProductForEditor } from '@/lib/server/repos/products'
import { storePrimaryHost } from '@/lib/server/repos/orders'
import { Badge, StatusBadge } from '@/components/ui/Badge'
import { PageHeader } from '@/components/ui/Card'
import { ProductEditor } from '../ProductEditor'

export const metadata = { title: 'Edit product' }

export default async function EditProduct({ params }: { params: Promise<{ store: string; id: string }> }) {
  const { store: slug, id } = await params
  const { store } = await pageStoreAdmin(slug)
  const db = await getDb()
  const data = await getProductForEditor(db, store.id, id)
  if (!data) notFound()
  const p = data.product
  const host = await storePrimaryHost(db, store)
  return (
    <>
      <PageHeader back={<Link href={`/admin/${store.slug}/products`} className="inline-flex items-center gap-1 text-sm text-zinc-500 hover:text-zinc-900"><ArrowLeft className="size-4" /> Products</Link>}
        title={<span className="flex flex-wrap items-center gap-3">{p.title} {p.archived_reason === 'plan_limit' ? <Badge tone="amber" dot>Archived: over plan limit</Badge> : <StatusBadge status={p.status} />}</span>}
        description={<span className="font-mono text-xs">{p.sku}</span>} />
      <ProductEditor key={p.updated_at} storeSlug={store.slug} storeUrl={p.status === 'active' ? storeUrl(host, `/p/${p.slug}`) : null} initial={{
        id: p.id, updatedAt: new Date(p.updated_at).toISOString(), status: p.status, sku: p.sku, title: p.title, descriptionHtml: p.description_html, gstRate: Number(p.gst_rate),
        hsn: p.hsn ?? '', unit: p.unit, minOrderQty: p.min_order_qty, basePricePaise: Number(p.base_price_paise), mrpPaise: p.mrp_paise == null ? null : Number(p.mrp_paise),
        lowStockAt: p.low_stock_at, stock: p.stock == null ? null : Number(p.stock), levels: data.levels.map((l: any) => ({ name: l.name, kind: l.kind })),
        nodes: data.nodes.map((n) => ({ ...n, pricePaise: n.pricePaise == null ? null : Number(n.pricePaise) })), images: data.images,
      }} />
    </>
  )
}
