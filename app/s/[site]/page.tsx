import Link from 'next/link'
import { Check, ChevronRight, PackageSearch, Search } from 'lucide-react'
import { notFound } from 'next/navigation'
import { getDb } from '@/lib/server/db'
import { getStorefront, isOpenForOrders } from '@/lib/server/repos/stores'
import { listStoreCatalog, listStoreProducts } from '@/lib/server/repos/products'
import { planUsage } from '@/lib/server/repos/subscriptions'
import { listStoreCategories } from '@/lib/server/repos/categories'
import { ProductCard } from '@/components/store/ProductCard'
import { StoreClosed } from '@/components/store/StoreClosed'
import { QuickProductCard } from '@/components/store/QuickProductCard'
import { StoreHero } from '@/components/store/StoreHero'

export default async function StoreHome({ params, searchParams }: { params: Promise<{ site: string }>; searchParams: Promise<{ q?: string; sort?: string; c?: string }> }) {
  const sf = await getStorefront(decodeURIComponent((await params).site))
  if (!sf) notFound()
  const name = sf.settings.profile.displayName || sf.store.name
  if (!isOpenForOrders(sf.store)) return <StoreClosed name={name} status={sf.store.status} />
  const { q, sort, c } = await searchParams
  const db = await getDb()
  const [usage, categories] = await Promise.all([planUsage(db, sf.store.id), listStoreCategories(db, sf.store.id)])
  // ?c=slug1,slug2: products in ANY of the picked categories
  const picked = categories.filter((x) => (c ?? '').split(',').includes(x.slug))
  const categoryIds = picked.length ? picked.map((x) => x.id) : undefined
  const filtered = !!q || !!picked.length
  const quick = sf.settings.theme.layout === 'quick'
  const search = q?.slice(0, 60)
  const products = quick ? [] : await listStoreProducts(db, sf.store.id, { search, limit: usage.limit, sort, categoryIds })
  const full = quick ? await listStoreCatalog(db, sf.store.id, { search, limit: usage.limit, sort, categoryIds }) : []
  const count = quick ? full.length : products.length
  const priceNote = sf.company.gstin ? (sf.settings.bill.priceMode === 'exclusive' ? '+ GST' : 'incl. GST') : ''
  const p = sf.settings.profile
  const href = (slugs: string[]) => {
    const u = new URLSearchParams()
    if (q) u.set('q', q)
    if (sort) u.set('sort', sort)
    if (slugs.length) u.set('c', slugs.join(','))
    const s = u.toString()
    return s ? `/?${s}` : '/'
  }
  const pickedSlugs = picked.map((x) => x.slug)
  const toggle = (slug: string) => href(pickedSlugs.includes(slug) ? pickedSlugs.filter((x) => x !== slug) : [...pickedSlugs, slug])
  // Classic home with no filter: a row per category, then everything
  const sections = !quick && !filtered ? categories.map((cat) => ({ ...cat, items: products.filter((x) => x.categoryIds.includes(cat.id)) })).filter((x) => x.items.length > 0) : []
  const heading = q ? `Results for “${q}”` : picked.length ? picked.map((x) => x.name).join(', ') : 'All products'
  return (
    <>
      {!filtered && <StoreHero profile={p} name={name} />}
      <section className="mx-auto max-w-7xl px-4 py-8 sm:px-6">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <h2 className="text-xl font-bold tracking-tight">{sections.length ? 'Shop by category' : heading} {!sections.length && <span className="ml-1 text-sm font-medium text-st-muted">{count}</span>}</h2>
          <form className="flex flex-wrap gap-2 sm:flex-nowrap" role="search">
            <label className="relative min-w-0 basis-full sm:w-72 sm:basis-auto sm:flex-none">
              <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-st-muted" />
              <input name="q" defaultValue={q} placeholder="Search products" aria-label="Search products" className="h-10 w-full rounded-st border border-st-border bg-st-card pl-9 pr-3 text-sm outline-none focus:border-st-primary focus:ring-4 focus:ring-st-primary/15" />
            </label>
            {c && <input type="hidden" name="c" value={pickedSlugs.join(',')} />}
            <select name="sort" defaultValue={sort ?? ''} aria-label="Sort" className="h-10 flex-1 rounded-st sm:flex-none border border-st-border bg-st-card px-3 text-sm outline-none focus:border-st-primary">
              <option value="">Newest</option><option value="price_asc">Price: low to high</option><option value="price_desc">Price: high to low</option>
            </select>
            <button className="h-10 rounded-st bg-st-primary px-4 text-sm font-semibold text-st-on-primary">Go</button>
          </form>
        </div>
        {categories.length > 0 && (
          <nav aria-label="Categories" className="-mx-4 mt-4 flex gap-2 overflow-x-auto px-4 pb-1 scrollbar-thin sm:mx-0 sm:flex-wrap sm:px-0">
            <Link href={href([])} scroll={false} aria-current={!picked.length ? 'page' : undefined} className={chip(!picked.length)}>All</Link>
            {categories.map((cat) => {
              const on = pickedSlugs.includes(cat.slug)
              return <Link key={cat.id} href={toggle(cat.slug)} scroll={false} aria-pressed={on} className={chip(on)}>{on && <Check className="size-3.5" strokeWidth={3} />}{cat.name}</Link>
            })}
          </nav>
        )}
        {sections.map((sec) => (
          <div key={sec.id} className="mt-8">
            <div className="flex items-center justify-between gap-3">
              <h3 className="text-lg font-bold tracking-tight">{sec.name} <span className="ml-1 text-sm font-medium text-st-muted">{sec.items.length}</span></h3>
              <Link href={href([sec.slug])} className="inline-flex shrink-0 items-center gap-0.5 text-sm font-semibold text-st-primary hover:underline">See all <ChevronRight className="size-4" /></Link>
            </div>
            <div className="-mx-4 mt-3 flex snap-x gap-3 overflow-x-auto px-4 pb-2 scrollbar-thin sm:mx-0 sm:gap-5 sm:px-0">
              {sec.items.slice(0, 8).map((item) => <div key={item.id} className="w-[44%] shrink-0 snap-start sm:w-[30%] md:w-[23%]"><ProductCard p={item} /></div>)}
            </div>
          </div>
        ))}
        {sections.length > 0 && <h3 className="mt-10 text-lg font-bold tracking-tight">All products <span className="ml-1 text-sm font-medium text-st-muted">{count}</span></h3>}
        {count === 0 ? (
          <div className="flex flex-col items-center py-20 text-center">
            <PackageSearch className="size-10 text-st-muted" />
            <p className="mt-4 font-semibold">{filtered ? 'Nothing found' : 'New products are coming soon'}</p>
            {filtered && <Link href="/" className="mt-3 text-sm font-medium text-st-primary hover:underline">See all products</Link>}
          </div>
        ) : quick ? (
          <div className="mt-6 grid gap-5 sm:grid-cols-2 xl:grid-cols-3">
            {full.map((item) => <QuickProductCard key={item.id} p={item} priceNote={priceNote} />)}
          </div>
        ) : (
          <div className="mt-6 grid grid-cols-2 gap-3 sm:gap-5 md:grid-cols-3 lg:grid-cols-4">
            {products.map((p, i) => <ProductCard key={p.id} p={p} priority={i < 4} />)}
          </div>
        )}
      </section>
    </>
  )
}

const chip = (on: boolean) => 'inline-flex h-9 shrink-0 items-center gap-1 rounded-full border px-3.5 text-sm font-medium transition ' +
  (on ? 'border-st-primary bg-st-primary text-st-on-primary' : 'border-st-border bg-st-card hover:border-st-primary')
