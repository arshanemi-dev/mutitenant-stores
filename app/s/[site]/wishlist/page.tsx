import Link from 'next/link'
import { notFound, redirect } from 'next/navigation'
import { Heart } from 'lucide-react'
import { getDb } from '@/lib/server/db'
import { getStorefront, isOpenForOrders } from '@/lib/server/repos/stores'
import { currentCustomer } from '@/lib/server/storefront'
import { wishlistIds } from '@/lib/server/repos/wishlist'
import { listStoreCatalog, listStoreProducts } from '@/lib/server/repos/products'
import { planUsage } from '@/lib/server/repos/subscriptions'
import { ProductCard } from '@/components/store/ProductCard'
import { QuickProductCard } from '@/components/store/QuickProductCard'
import { StoreClosed } from '@/components/store/StoreClosed'

export const metadata = { title: 'Wishlist' }

export default async function Wishlist({ params }: { params: Promise<{ site: string }> }) {
  const sf = await getStorefront(decodeURIComponent((await params).site))
  if (!sf) notFound()
  const c = await currentCustomer(sf.store.id)
  if (!c) redirect('/login?next=/wishlist')
  const name = sf.settings.profile.displayName || sf.store.name
  if (!isOpenForOrders(sf.store)) return <StoreClosed name={name} status={sf.store.status} />
  const db = await getDb()
  const ids = await wishlistIds(db, sf.store.id, c.id)
  const usage = await planUsage(db, sf.store.id)
  const quick = sf.settings.theme.layout === 'quick'
  // Keep the order the buyer saved them in (newest first). Products no longer on sale drop out.
  const order = new Map(ids.map((id, i) => [id, i]))
  const byOrder = <T extends { id: string }>(list: T[]) => list.sort((a, b) => (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0))
  const cards = !ids.length || quick ? [] : byOrder(await listStoreProducts(db, sf.store.id, { limit: usage.limit, ids }))
  const full = !ids.length || !quick ? [] : byOrder(await listStoreCatalog(db, sf.store.id, { limit: usage.limit, ids }))
  const count = quick ? full.length : cards.length
  const priceNote = sf.company.gstin ? (sf.settings.bill.priceMode === 'exclusive' ? '+ GST' : 'incl. GST') : ''

  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 sm:py-10">
      <div className="flex items-center gap-3">
        <span className="grid size-11 place-items-center rounded-st-lg bg-rose-50 text-rose-500"><Heart className="size-5 fill-rose-500" /></span>
        <div>
          <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">Wishlist</h1>
          <p className="text-sm text-st-muted">{count ? `${count} saved product${count === 1 ? '' : 's'} — tap the heart to remove` : 'Products you save show up here'}</p>
        </div>
      </div>
      {count === 0 ? (
        <div className="mt-10 flex flex-col items-center rounded-st-lg border border-dashed border-st-border py-16 text-center">
          <Heart className="size-10 text-st-muted" />
          <p className="mt-4 font-semibold">Nothing saved yet</p>
          <p className="mt-1 max-w-sm text-sm text-st-muted">Tap the heart on any product to save it here for later.</p>
          <Link href="/" className="mt-5 rounded-st bg-st-primary px-5 py-2.5 text-sm font-semibold text-st-on-primary">Browse products</Link>
        </div>
      ) : quick ? (
        <div className="mt-6 grid gap-5 sm:grid-cols-2 xl:grid-cols-3">
          {full.map((item) => <QuickProductCard key={item.id} p={item} priceNote={priceNote} />)}
        </div>
      ) : (
        <div className="mt-6 grid grid-cols-2 gap-3 sm:gap-5 md:grid-cols-3 lg:grid-cols-4">
          {cards.map((p, i) => <ProductCard key={p.id} p={p} priority={i < 4} />)}
        </div>
      )}
    </div>
  )
}
