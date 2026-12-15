import Link from 'next/link'
import { ChevronRight, PackageSearch, Search } from 'lucide-react'
import { notFound } from 'next/navigation'
import { getDb } from '@/lib/server/db'
import { getStorefront, isOpenForOrders } from '@/lib/server/repos/stores'
import { listStoreCatalog, listStoreProducts, type QuickProduct } from '@/lib/server/repos/products'
import { planUsage } from '@/lib/server/repos/subscriptions'
import { listStoreCategories } from '@/lib/server/repos/categories'
import { leafNodes } from '@/lib/shared/priceTree'
import { applyFilters, facets, filterHref, parsePicked, pickedCount, type FilterFacts } from '@/lib/shared/storeFilters'
import { ProductCard } from '@/components/store/ProductCard'
import { StoreClosed } from '@/components/store/StoreClosed'
import { QuickProductCard } from '@/components/store/QuickProductCard'
import { StoreHero } from '@/components/store/StoreHero'
import { StoreFilters } from '@/components/store/StoreFilters'

type SP = { q?: string; sort?: string; c?: string; col?: string; sz?: string; stock?: string }

/** Colour, size and stock facts of a quick-layout product (the classic cards already carry them). */
function quickFacts(p: QuickProduct): QuickProduct & FilterFacts {
  const kindAt = (depth: number) => p.levels[depth - 1]?.kind
  const active = p.nodes.filter((n) => n.isActive)
  const colors = active.filter((n) => n.colorHex && (kindAt(n.depth) === 'color' || n.depth === 1)).map((n) => ({ value: n.value, hex: n.colorHex! }))
  const sizes = [...new Set(active.filter((n) => kindAt(n.depth) === 'size').map((n) => n.value.trim()))]
  const inStock = p.nodes.length === 0 ? p.stock == null || p.stock > 0 : leafNodes(p.nodes).some((n) => n.isActive && (n.stock ?? 0) > 0)
  return { ...p, colors, sizes, inStock }
}

export default async function StoreHome({ params, searchParams }: { params: Promise<{ site: string }>; searchParams: Promise<SP> }) {
  const sf = await getStorefront(decodeURIComponent((await params).site))
  if (!sf) notFound()
  const name = sf.settings.profile.displayName || sf.store.name
  if (!isOpenForOrders(sf.store)) return <StoreClosed name={name} status={sf.store.status} />
  const sp = await searchParams
  const { q, sort } = sp
  const db = await getDb()
  const [usage, categories] = await Promise.all([planUsage(db, sf.store.id), listStoreCategories(db, sf.store.id)])
  const quick = sf.settings.theme.layout === 'quick'
  const search = q?.slice(0, 60)

  // Everything that matches the search; the filters then narrow it here (so their counts are exact).
  const all: Array<FilterFacts & { id: string }> = quick
    ? (await listStoreCatalog(db, sf.store.id, { search, limit: usage.limit, sort })).map(quickFacts)
    : await listStoreProducts(db, sf.store.id, { search, limit: usage.limit, sort })
  const picked = parsePicked(sp)
  const catBySlug = new Map(categories.map((x) => [x.slug, x]))
  picked.c = picked.c.filter((s) => catBySlug.has(s))
  const shown = applyFilters(all, picked, (s) => catBySlug.get(s)?.id)
  const f = facets(all)
  const catOptions = categories.map((x) => ({ key: x.slug, label: x.name, count: all.filter((p) => p.categoryIds.includes(x.id)).length }))
    .filter((o) => o.count > 0 || picked.c.includes(o.key))
  const active = pickedCount(picked)
  const filtered = !!q || active > 0
  const keep = { q, sort }

  const priceNote = sf.company.gstin ? (sf.settings.bill.priceMode === 'exclusive' ? '+ GST' : 'incl. GST') : ''
  const products = quick ? [] : (shown as Awaited<ReturnType<typeof listStoreProducts>>)
  const full = quick ? (shown as Array<QuickProduct & FilterFacts>) : []
  const count = shown.length
  // Classic home with no search or filter: a row per category, then everything
  const sections = !quick && !filtered
    ? categories.map((cat) => ({ ...cat, items: products.filter((x) => x.categoryIds.includes(cat.id)) })).filter((x) => x.items.length > 0)
    : []
  const names = picked.c.map((s) => catBySlug.get(s)!.name)
  const heading = q ? `Results for “${q}”` : names.length ? names.join(', ') : active ? 'Filtered products' : 'All products'

  return (
    <>
      {!filtered && <StoreHero profile={sf.settings.profile} name={name} />}
      <section className="mx-auto max-w-7xl px-4 py-8 sm:px-6">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <h2 className="text-xl font-bold tracking-tight">{sections.length ? 'Shop by category' : heading} {!sections.length && <span className="ml-1 text-sm font-medium text-st-muted">{count}</span>}</h2>
          <form className="flex flex-wrap gap-2 sm:flex-nowrap" role="search">
            <label className="relative min-w-0 basis-full sm:w-72 sm:basis-auto sm:flex-none">
              <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-st-muted" />
              <input name="q" defaultValue={q} placeholder="Search products" aria-label="Search products" className="h-10 w-full rounded-st border border-st-border bg-st-card pl-9 pr-3 text-sm outline-none focus:border-st-primary focus:ring-4 focus:ring-st-primary/15" />
            </label>
            {picked.c.length > 0 && <input type="hidden" name="c" value={picked.c.join(',')} />}
            {picked.col.length > 0 && <input type="hidden" name="col" value={picked.col.join(',')} />}
            {picked.sz.length > 0 && <input type="hidden" name="sz" value={picked.sz.join(',')} />}
            {picked.stock && <input type="hidden" name="stock" value="1" />}
            <select name="sort" defaultValue={sort ?? ''} aria-label="Sort" className="h-10 flex-1 rounded-st sm:flex-none border border-st-border bg-st-card px-3 text-sm outline-none focus:border-st-primary">
              <option value="">Newest</option><option value="price_asc">Price: low to high</option><option value="price_desc">Price: high to low</option>
            </select>
            <button className="h-10 rounded-st bg-st-primary px-4 text-sm font-semibold text-st-on-primary">Go</button>
          </form>
        </div>
        <StoreFilters picked={picked} keep={keep} categories={catOptions} colors={f.colors} sizes={f.sizes} outOfStock={f.inStock < all.length} />
        {sections.map((sec) => (
          <div key={sec.id} className="mt-8">
            <div className="flex items-center justify-between gap-3">
              <h3 className="text-lg font-bold tracking-tight">{sec.name} <span className="ml-1 text-sm font-medium text-st-muted">{sec.items.length}</span></h3>
              <Link href={filterHref({ ...picked, c: [sec.slug] }, keep)} className="inline-flex shrink-0 items-center gap-0.5 text-sm font-semibold text-st-primary hover:underline">See all <ChevronRight className="size-4" /></Link>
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
            <p className="mt-4 font-semibold">{filtered ? 'Nothing matches' : 'New products are coming soon'}</p>
            {active > 0 && <Link href={filterHref({ c: [], col: [], sz: [], stock: false }, keep)} className="mt-3 text-sm font-medium text-st-primary hover:underline">Clear filters</Link>}
            {q && !active && <Link href="/" className="mt-3 text-sm font-medium text-st-primary hover:underline">See all products</Link>}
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
