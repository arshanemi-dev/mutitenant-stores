import Link from 'next/link'
import { ArrowLeft } from 'lucide-react'
import { pageStoreAdmin } from '@/lib/server/auth/guards'
import { getDb } from '@/lib/server/db'
import { planUsage } from '@/lib/server/repos/subscriptions'
import { Button } from '@/components/ui/Button'
import { Notice, PageHeader } from '@/components/ui/Card'
import { listCopySources } from '@/lib/server/repos/products'
import { listCategories } from '@/lib/server/repos/categories'
import { NewProductForm } from './NewProductForm'

export const metadata = { title: 'New product' }

export default async function NewProduct({ params }: { params: Promise<{ store: string }> }) {
  const { store: slug } = await params
  const { store } = await pageStoreAdmin(slug)
  const db = await getDb()
  const usage = await planUsage(db, store.id)
  const back = <Link href={`/admin/${store.slug}/products`} className="inline-flex items-center gap-1 text-sm text-zinc-500 hover:text-zinc-900"><ArrowLeft className="size-4" /> Products</Link>
  if (!usage.canAdd) return (<><PageHeader back={back} title="New product" /><Notice title="You can’t add products right now" action={<Button size="sm" href={`/admin/${store.slug}/plan`}>See plans</Button>}>{usage.reason}</Notice></>)
  return (
    <>
      <PageHeader back={back} title="New product" description={`${usage.used} of ${usage.limit} products used on your plan.`} />
      <NewProductForm storeSlug={store.slug} sources={await listCopySources(db, store.id)} categories={(await listCategories(db, store.id)).map((c) => ({ id: c.id, name: c.name }))} blank={{
        id: null, updatedAt: null, status: 'draft', sku: '', title: '', descriptionHtml: '', gstRate: 5, hsn: '', unit: 'pcs', minOrderQty: 1, basePricePaise: null, mrpPaise: null, lowStockAt: 5, stock: null,
        levels: [{ name: 'Color', kind: 'color' }, { name: 'Size', kind: 'size' }], nodes: [], images: [], categoryIds: [],
      }} />
    </>
  )
}
