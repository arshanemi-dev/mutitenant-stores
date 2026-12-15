import Link from 'next/link'
import { notFound } from 'next/navigation'
import { ArrowLeft } from 'lucide-react'
import { pageStoreAdmin } from '@/lib/server/auth/guards'
import { getDb } from '@/lib/server/db'
import { storeUrl } from '@/lib/server/env'
import { getProductForEditor, toEditorInitial } from '@/lib/server/repos/products'
import { listCategories } from '@/lib/server/repos/categories'
import { storePrimaryHost } from '@/lib/server/repos/orders'
import { Badge, StatusBadge } from '@/components/ui/Badge'
import { PageHeader } from '@/components/ui/Card'
import { ProductEditor } from '../ProductEditor'

export const metadata = { title: 'Edit product' }

export default async function EditProduct({ params }: { params: Promise<{ store: string; id: string }> }) {
  const { store: slug, id } = await params
  const { store } = await pageStoreAdmin(slug)
  const db = await getDb()
  const [data, categories] = await Promise.all([getProductForEditor(db, store.id, id), listCategories(db, store.id)])
  if (!data) notFound()
  const p = data.product
  const host = await storePrimaryHost(db, store)
  return (
    <>
      <PageHeader back={<Link href={`/admin/${store.slug}/products`} className="inline-flex items-center gap-1 text-sm text-zinc-500 hover:text-zinc-900"><ArrowLeft className="size-4" /> Products</Link>}
        title={<span className="flex flex-wrap items-center gap-3">{p.title} {p.archived_reason === 'plan_limit' ? <Badge tone="amber" dot>Archived: over plan limit</Badge> : <StatusBadge status={p.status} />}</span>}
        description={<span className="font-mono text-xs">{p.sku}</span>} />
      <ProductEditor key={p.updated_at} storeSlug={store.slug} storeUrl={p.status === 'active' ? storeUrl(host, `/p/${p.slug}`) : null} initial={toEditorInitial(data)} categories={categories.map((c) => ({ id: c.id, name: c.name }))} />
    </>
  )
}
