import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { ChevronRight } from 'lucide-react'
import { getDb } from '@/lib/server/db'
import { getStorefront, isOpenForOrders } from '@/lib/server/repos/stores'
import { getStoreProduct, listStoreCatalog } from '@/lib/server/repos/products'
import { planUsage } from '@/lib/server/repos/subscriptions'
import { StoreClosed } from '@/components/store/StoreClosed'
import { ProductView } from './ProductView'
import { QuickProductCard } from '@/components/store/QuickProductCard'

type P = { params: Promise<{ site: string; slug: string }> }

async function load(params: P['params']) {
  const { site, slug } = await params
  const sf = await getStorefront(decodeURIComponent(site))
  if (!sf) return null
  const db = await getDb()
  const usage = await planUsage(db, sf.store.id)
  const data = await getStoreProduct(db, sf.store.id, slug, usage.limit)
  return { sf, data }
}

export async function generateMetadata({ params }: P): Promise<Metadata> {
  const r = await load(params)
  if (!r?.data) return { title: 'Product not found' }
  const img = r.data.images[0]?.variants?.['1000']
  return { title: r.data.product.title, openGraph: img ? { images: [img] } : undefined }
}

export default async function ProductPage({ params }: P) {
  const r = await load(params)
  if (!r) notFound()
  if (!isOpenForOrders(r.sf.store)) return <StoreClosed name={r.sf.store.name} status={r.sf.store.status} />
  if (!r.data) notFound()
  const priceNote = r.sf.settings.bill.priceMode === 'exclusive' && r.sf.company.gstin ? '+ GST' : r.sf.company.gstin ? 'incl. GST' : ''
  if (r.sf.settings.theme.layout === 'quick') {
    // Theme 2 has no product page: a shared product link shows its quick card.
    const usage = await planUsage(await getDb(), r.sf.store.id)
    const [item] = await listStoreCatalog(await getDb(), r.sf.store.id, { limit: usage.limit, slug: r.data.product.slug })
    return (
      <div className="mx-auto max-w-md px-4 py-6 sm:py-10">
        <nav className="mb-5 flex items-center gap-1.5 text-sm text-st-muted" aria-label="Breadcrumb"><Link href="/" className="hover:text-st-text">Catalog</Link><ChevronRight className="size-3.5" /><span className="truncate text-st-text">{item.title}</span></nav>
        <QuickProductCard p={item} priceNote={priceNote} />
      </div>
    )
  }
  const { product: p, levels, nodes, images } = r.data
  return (
    <div className="mx-auto max-w-7xl px-4 py-6 sm:px-6 sm:py-10">
      <nav className="mb-5 flex items-center gap-1.5 text-sm text-st-muted" aria-label="Breadcrumb">
        <Link href="/" className="hover:text-st-text">Catalog</Link><ChevronRight className="size-3.5" /><span className="truncate text-st-text">{p.title}</span>
      </nav>
      <ProductView
        product={{ id: p.id, slug: p.slug, title: p.title, sku: p.sku, descriptionHtml: p.description_html, basePricePaise: Number(p.base_price_paise), mrpPaise: p.mrp_paise == null ? null : Number(p.mrp_paise),
          gstRate: Number(p.gst_rate), hsn: p.hsn, unit: p.unit, minOrderQty: p.min_order_qty }}
        levels={levels.map((l: any) => ({ name: l.name, kind: l.kind }))}
        nodes={nodes.map((n) => ({ ...n, pricePaise: n.pricePaise == null ? null : Number(n.pricePaise) }))}
        images={images.map((i) => ({ id: i.id, galleryId: i.galleryId, position: i.position, variants: i.variants, alt: i.alt }))}
        priceNote={priceNote}
      />
    </div>
  )
}
