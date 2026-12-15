import { ArrowLeft } from 'lucide-react'
import { pageStoreAdmin } from '@/lib/server/auth/guards'
import { getDb } from '@/lib/server/db'
import { listCategories, MAX_CATEGORIES } from '@/lib/server/repos/categories'
import { PageHeader } from '@/components/ui/Card'
import { Button } from '@/components/ui/Button'
import { CategoryList } from './CategoryList'

export const metadata = { title: 'Categories' }

export default async function CategoriesPage({ params }: { params: Promise<{ store: string }> }) {
  const { store: slug } = await params
  const { store } = await pageStoreAdmin(slug)
  const categories = await listCategories(await getDb(), store.id)
  return (
    <>
      <PageHeader title="Categories" back={<Button size="sm" variant="ghost" href={`/admin/${store.slug}/products`} icon={<ArrowLeft className="size-4" />}>Products</Button>}
        description="Group your products (Sarees, Cotton, New arrivals…). A product can be in many categories. Customers see them as filters and sections on your store, in this order." />
      <CategoryList storeSlug={store.slug} initial={categories.map((c) => ({ id: c.id, name: c.name, products: c.products }))} max={MAX_CATEGORIES} />
    </>
  )
}
