import Link from 'next/link'
import { PackageSearch, Search, ShieldCheck, Truck, FileText } from 'lucide-react'
import { notFound } from 'next/navigation'
import { getDb } from '@/lib/server/db'
import { getStorefront, isOpenForOrders } from '@/lib/server/repos/stores'
import { listStoreCatalog, listStoreProducts } from '@/lib/server/repos/products'
import { planUsage } from '@/lib/server/repos/subscriptions'
import { ProductCard } from '@/components/store/ProductCard'
import { StoreClosed } from '@/components/store/StoreClosed'
import { QuickProductCard } from '@/components/store/QuickProductCard'

export default async function StoreHome({ params, searchParams }: { params: Promise<{ site: string }>; searchParams: Promise<{ q?: string; sort?: string }> }) {
  const sf = await getStorefront(decodeURIComponent((await params).site))
  if (!sf) notFound()
  const name = sf.settings.profile.displayName || sf.store.name
  if (!isOpenForOrders(sf.store)) return <StoreClosed name={name} status={sf.store.status} />
  const { q, sort } = await searchParams
  const db = await getDb()
  const usage = await planUsage(db, sf.store.id)
  const quick = sf.settings.theme.layout === 'quick'
  const search = q?.slice(0, 60)
  const products = quick ? [] : await listStoreProducts(db, sf.store.id, { search, limit: usage.limit, sort })
  const full = quick ? await listStoreCatalog(db, sf.store.id, { search, limit: usage.limit, sort }) : []
  const count = quick ? full.length : products.length
  const priceNote = sf.company.gstin ? (sf.settings.bill.priceMode === 'exclusive' ? '+ GST' : 'incl. GST') : ''
  const p = sf.settings.profile
  return (
    <>
      {!q && (
        <section className="relative overflow-hidden bg-st-primary text-st-on-primary">
          <div className="pointer-events-none absolute inset-0 opacity-[0.12] [background-image:radial-gradient(currentColor_1px,transparent_1px)] [background-size:18px_18px]" />
          <div className="pointer-events-none absolute -right-24 -top-24 size-96 rounded-full bg-st-accent/30 blur-3xl" />
          <div className="relative mx-auto max-w-7xl px-4 py-12 sm:px-6 sm:py-16">
            {p.tagline && <p className="text-xs font-semibold uppercase tracking-[0.18em] opacity-80">{p.tagline}</p>}
            <h1 className="mt-3 max-w-2xl text-3xl font-bold leading-tight tracking-tight sm:text-5xl">{p.bannerTitle || `Welcome to ${name}`}</h1>
            <p className="mt-4 max-w-xl text-base opacity-90 sm:text-lg">{p.bannerText || 'Browse the catalog, add to cart and get your GST bill on WhatsApp.'}</p>
            <div className="mt-8 flex flex-wrap gap-x-6 gap-y-2 text-sm opacity-90">
              <span className="inline-flex items-center gap-2"><FileText className="size-4" /> GST bill with every order</span>
              <span className="inline-flex items-center gap-2"><ShieldCheck className="size-4" /> Login with a one-time code</span>
              <span className="inline-flex items-center gap-2"><Truck className="size-4" /> Fast dispatch</span>
            </div>
          </div>
        </section>
      )}
      <section className="mx-auto max-w-7xl px-4 py-8 sm:px-6">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <h2 className="text-xl font-bold tracking-tight">{q ? `Results for “${q}”` : 'All products'} <span className="ml-1 text-sm font-medium text-st-muted">{count}</span></h2>
          <form className="flex flex-wrap gap-2 sm:flex-nowrap" role="search">
            <label className="relative min-w-0 basis-full sm:w-72 sm:basis-auto sm:flex-none">
              <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-st-muted" />
              <input name="q" defaultValue={q} placeholder="Search products" aria-label="Search products" className="h-10 w-full rounded-st border border-st-border bg-st-card pl-9 pr-3 text-sm outline-none focus:border-st-primary focus:ring-4 focus:ring-st-primary/15" />
            </label>
            <select name="sort" defaultValue={sort ?? ''} aria-label="Sort" className="h-10 flex-1 rounded-st sm:flex-none border border-st-border bg-st-card px-3 text-sm outline-none focus:border-st-primary">
              <option value="">Newest</option><option value="price_asc">Price: low to high</option><option value="price_desc">Price: high to low</option>
            </select>
            <button className="h-10 rounded-st bg-st-primary px-4 text-sm font-semibold text-st-on-primary">Go</button>
          </form>
        </div>
        {count === 0 ? (
          <div className="flex flex-col items-center py-20 text-center">
            <PackageSearch className="size-10 text-st-muted" />
            <p className="mt-4 font-semibold">{q ? 'Nothing found' : 'New products are coming soon'}</p>
            {q && <Link href="/" className="mt-3 text-sm font-medium text-st-primary hover:underline">See all products</Link>}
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
