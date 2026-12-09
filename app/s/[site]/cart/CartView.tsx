'use client'

import Link from 'next/link'
import { AlertCircle, ArrowRight, ImageOff, ShoppingBag, Trash2 } from 'lucide-react'
import { formatINR } from '@/lib/shared/money'
import { useCart } from '@/components/store/Cart'
import { usePricedCart } from '@/components/store/usePricedCart'
import { Summary } from '@/components/store/Summary'
import { Spinner } from '@/components/ui/Spinner'
import { Stepper } from '../p/[slug]/ProductView'

export function CartView() {
  const cart = useCart()
  const { data, loading } = usePricedCart(cart.lines, cart.ready)
  if (!cart.ready) return <div className="grid place-items-center py-32"><Spinner className="size-6 text-st-muted" /></div>
  if (!cart.lines.length) return (
    <div className="mx-auto flex max-w-md flex-col items-center px-6 py-24 text-center">
      <span className="grid size-16 place-items-center rounded-full bg-st-primary/10 text-st-primary"><ShoppingBag className="size-7" /></span>
      <h1 className="mt-5 text-2xl font-bold">Your cart is empty</h1>
      <p className="mt-2 text-st-muted">Browse the catalog and add what you need.</p>
      <Link href="/" className="mt-6 rounded-st bg-st-primary px-5 py-3 font-semibold text-st-on-primary">Browse products</Link>
    </div>
  )
  const priced = (productId: string, nodeId: string | null) => data?.lines.find((l) => l.productId === productId && l.nodeId === nodeId)
  const problems = data?.lines.filter((l) => l.problem) ?? []
  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 sm:py-10">
      <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">Cart <span className="text-base font-medium text-st-muted">{cart.count} item{cart.count === 1 ? '' : 's'}</span></h1>
      <div className="mt-6 grid gap-8 lg:grid-cols-[1fr_380px]">
        <ul className="divide-y divide-st-border overflow-hidden rounded-st-lg border border-st-border bg-st-card">
          {cart.lines.map((l) => {
            const p = priced(l.productId, l.nodeId)
            const price = p?.unitPricePaise ?? l.pricePaise
            return (
              <li key={`${l.productId}:${l.nodeId}`} className="flex gap-4 p-4">
                <Link href={`/p/${l.slug}`} className="size-24 shrink-0 overflow-hidden rounded-st bg-st-surface sm:size-28">
                  {l.image ? <img src={l.image} alt="" className="size-full object-cover" /> : <span className="grid size-full place-items-center text-st-muted"><ImageOff className="size-5" /></span>}
                </Link>
                <div className="flex min-w-0 flex-1 flex-col">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <Link href={`/p/${l.slug}`} className="line-clamp-2 font-medium hover:underline">{l.title}</Link>
                      {l.variant && <p className="mt-0.5 text-sm text-st-muted">{l.variant}</p>}
                      <p className="mt-1 text-sm tabular-nums">{formatINR(price)} <span className="text-st-muted">each</span>{p && p.unitPricePaise !== l.pricePaise && <span className="ml-2 text-xs text-amber-600">price updated</span>}</p>
                    </div>
                    <p className="shrink-0 font-bold tabular-nums">{formatINR(price * l.qty)}</p>
                  </div>
                  {p?.problem && <p className="mt-2 inline-flex items-center gap-1.5 text-sm font-medium text-rose-600"><AlertCircle className="size-4" /> {p.problem}</p>}
                  <div className="mt-auto flex items-center justify-between pt-3">
                    <Stepper size="sm" value={l.qty} min={1} max={p?.stock ?? 100000} onChange={(q) => cart.setQty(l.productId, l.nodeId, q)} />
                    <button onClick={() => cart.remove(l.productId, l.nodeId)} className="inline-flex items-center gap-1.5 text-sm text-st-muted hover:text-rose-600"><Trash2 className="size-4" /> Remove</button>
                  </div>
                </div>
              </li>
            )
          })}
        </ul>
        <aside className="h-fit rounded-st-lg border border-st-border bg-st-card p-5 lg:sticky lg:top-24">
          <h2 className="mb-4 font-bold">Order summary</h2>
          {data ? <Summary data={data} note="GST is worked out for your delivery state at checkout." /> : <div className="grid place-items-center py-8">{loading ? <Spinner className="text-st-muted" /> : null}</div>}
          {problems.length > 0 && <p className="mt-4 rounded-st bg-rose-500/10 px-3 py-2 text-sm text-rose-600">Fix {problems.length === 1 ? 'the item' : `${problems.length} items`} marked in red to continue.</p>}
          <Link href="/checkout" aria-disabled={!data || problems.length > 0} className={`mt-5 flex h-12 items-center justify-center gap-2 rounded-st bg-st-primary font-semibold text-st-on-primary shadow-lg shadow-st-primary/20 transition hover:brightness-110 ${!data || problems.length ? 'pointer-events-none opacity-50' : ''}`}>
            Checkout <ArrowRight className="size-4" />
          </Link>
          <Link href="/" className="mt-3 block text-center text-sm text-st-muted hover:text-st-text">Continue shopping</Link>
        </aside>
      </div>
    </div>
  )
}
