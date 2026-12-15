import Link from 'next/link'
import { ChevronRight, PackageSearch, Search } from 'lucide-react'
import { notFound } from 'next/navigation'
import { getDb } from '@/lib/server/db'
import { getStorefront, isOpenForOrders } from '@/lib/server/repos/stores'
import { listStoreCatalog, listStoreProducts } from '@/lib/server/repos/products'
import { planUsage } from '@/lib/server/repos/subscriptions'
import { listStoreCategories } from '@/lib/server/repos/categories'
import { buildGroups, emptyPicked, filterHref, matches, parsePicked, pickedCount, productFact, productOptions, type Fact } from '@/lib/shared/storeFilters'
import { ProductCard } from '@/components/store/ProductCard'
import { StoreClosed } from '@/components/store/StoreClosed'
import { QuickProductCard } from '@/components/store/QuickProductCard'
import { StoreHero } from '@/components/store/StoreHero'
import { StoreFilters } from '@/components/store/StoreFilters'

type SP = Record<string, string | string[] | undefined>
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v)

export default async function StoreHome({ params, searchParams }: { params: Promise<{ site: string }>; searchParams: Promise<SP> }) {
  const sf = await getStorefront(decodeURIComponent((await params).site))
  if (!sf) notFound()
  const name = sf.settings.profile.displayName || sf.store.name
  if (!isOpenForOrders(sf.store)) return <StoreClosed name={name} status={sf.store.status} />
  const sp = await searchParams
  const q = one(sp.q), sort = one(sp.sort)
  const db = await getDb()
  const [usage, categories] = await Promise.all([planUsage(db, sf.store.id), listStoreCategories(db, sf.store.id)])
  const quick = sf.settings.theme.layout === 'quick'
  const search = q?.slice(0, 60)
  const slugOf = new Map(categories.map((x) => [x.id, x.slug]))
  const slugs = (ids: string[]) => ids.map((id) => slugOf.get(id)).filter((x): x is string => !!x)

  // Everything that matches the search, with each product's filter facts. The filters then narrow it
  // here, and the same facts go to the Filters panel for its live counts.
  const cards = quick ? [] : await listStoreProducts(db, sf.store.id, { search, limit: usage.limit, sort })
  const catalog = quick ? await listStoreCatalog(db, sf.store.id, { search, limit: usage.limit, sort }) : []
  const options = quick ? catalog.map((p) => productOptions(p.levels.map((l, i) => ({ ...l, depth: i + 1 })), p.nodes)) : cards.map((c) => c.options)
  const facts: Fact[] = quick
    ? catalog.map((p, i) => productFact({ categorySlugs: slugs(p.categoryIds), options: options[i], nodes: p.nodes, basePricePaise: p.basePricePaise, stock: p.stock }))
    : cards.map((c, i) => ({ o: { ...(c.categoryIds.length ? { c: slugs(c.categoryIds) } : {}), ...Object.fromEntries(options[i].map((g) => [g.key, g.values.map((v) => v.key)])) }, s: c.inStock, p: [c.priceMin, c.priceMax] }))
  const usedCats = categories.filter((x) => facts.some((f) => f.o.c?.includes(x.slug)))
  const groups = buildGroups(usedCats, options)
  const picked = parsePicked(sp, groups)
  const keep = { q, sort }
  const hit = facts.map((f) => matches(f, picked))
  const products = cards.filter((_, i) => hit[i])
  const full = catalog.filter((_, i) => hit[i])
  const count = quick ? full.length : products.length
  const active = pickedCount(picked)
  const filtered = !!q || active > 0
  const prices = facts.flatMap((f) => f.p)
  const priceBounds: [number, number] = prices.length ? [Math.floor(Math.min(...prices) / 100), Math.ceil(Math.max(...prices) / 100)] : [0, 0]

  const priceNote = sf.company.gstin ? (sf.settings.bill.priceMode === 'exclusive' ? '+ GST' : 'incl. GST') : ''
  // Classic home with no search or filter: a row per category, then everything
  const sections = !quick && !filtered
    ? usedCats.map((cat) => ({ ...cat, items: products.filter((x) => x.categoryIds.includes(cat.id)) })).filter((x) => x.items.length > 0)
    : []
  const names = (picked.o.c ?? []).map((s) => categories.find((x) => x.slug === s)!.name)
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
            {Object.entries(picked.o).map(([k, v]) => v.length > 0 && <input key={k} type="hidden" name={k} value={v.join(',')} />)}
            {picked.stock && <input type="hidden" name="stock" value="1" />}
            {picked.pmin != null && <input type="hidden" name="pmin" value={picked.pmin} />}
            {picked.pmax != null && <input type="hidden" name="pmax" value={picked.pmax} />}
            <select name="sort" defaultValue={sort ?? ''} aria-label="Sort" className="h-10 flex-1 rounded-st sm:flex-none border border-st-border bg-st-card px-3 text-sm outline-none focus:border-st-primary">
              <option value="">Newest</option><option value="price_asc">Price: low to high</option><option value="price_desc">Price: high to low</option>
            </select>
            <button className="h-10 rounded-st bg-st-primary px-4 text-sm font-semibold text-st-on-primary">Go</button>
          </form>
        </div>
        <StoreFilters groups={groups} facts={facts} picked={picked} keep={keep} priceBounds={priceBounds} />
        {sections.map((sec) => (
          <div key={sec.id} className="mt-8">
            <div className="flex items-center justify-between gap-3">
              <h3 className="text-lg font-bold tracking-tight">{sec.name} <span className="ml-1 text-sm font-medium text-st-muted">{sec.items.length}</span></h3>
              <Link href={filterHref({ ...emptyPicked(), o: { c: [sec.slug] } }, keep)} className="inline-flex shrink-0 items-center gap-0.5 text-sm font-semibold text-st-primary hover:underline">See all <ChevronRight className="size-4" /></Link>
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
            {active > 0 && <Link href={filterHref(emptyPicked(), keep)} className="mt-3 text-sm font-medium text-st-primary hover:underline">Clear filters</Link>}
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
