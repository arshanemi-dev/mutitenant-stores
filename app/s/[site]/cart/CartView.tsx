'use client'

import { useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { AlertCircle, ArrowLeft, ImageOff, MessageCircleQuestion, Share2, ShoppingBag, Trash2 } from 'lucide-react'
import { api, errorText } from '@/lib/client/api'
import { formatINR } from '@/lib/shared/money'
import { useCart } from '@/components/store/Cart'
import { usePricedCart } from '@/components/store/usePricedCart'
import { Summary } from '@/components/store/Summary'
import { OtpLogin } from '@/components/store/OtpLogin'
import { StoreDialog } from '@/components/store/StoreDialog'
import { Spinner } from '@/components/ui/Spinner'
import { useToast } from '@/components/ui/Toast'
import { Stepper } from '@/components/store/Stepper'

export function CartView({ loggedIn }: { loggedIn: boolean }) {
  const router = useRouter()
  const toast = useToast()
  const cart = useCart()
  const { data, loading } = usePricedCart(cart.lines, cart.ready)
  const [login, setLogin] = useState(false)
  const [busy, setBusy] = useState(false)
  const [key] = useState(() => `${crypto.randomUUID()}${Date.now().toString(36)}`)

  async function start() {
    setBusy(true)
    try {
      const r = await api<{ orderId: string }>('/api/store/orders', { body: { idempotencyKey: key, items: cart.lines.map((l) => ({ productId: l.productId, nodeId: l.nodeId, qty: l.qty })) } })
      cart.clearLocal()
      router.push(`/orders/${r.orderId}?share=1`)
      router.refresh()
    } catch (e) {
      toast.error('Could not share your cart', errorText(e))
      setBusy(false)
    }
  }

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
      <Link href="/" className="mb-4 inline-flex items-center gap-1.5 text-sm text-st-muted hover:text-st-text"><ArrowLeft className="size-4" /> Continue shopping</Link>
      <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">Cart <span className="text-base font-medium text-st-muted">{cart.count} item{cart.count === 1 ? '' : 's'}</span></h1>
      <div className="mt-6 grid gap-8 lg:grid-cols-[1fr_380px]">
        <ul className="divide-y divide-st-border overflow-hidden rounded-st-lg border border-st-border bg-st-card">
          {cart.lines.map((l) => {
            const p = priced(l.productId, l.nodeId)
            const price = p?.unitPricePaise ?? l.pricePaise
            const href = l.slug ? `/p/${l.slug}` : '/'
            return (
              <li key={`${l.productId}:${l.nodeId}`} className="flex gap-4 p-4">
                <Link href={href} className="size-24 shrink-0 overflow-hidden rounded-st bg-st-surface sm:size-28">
                  {l.image ? <img src={l.image} alt="" className="size-full object-cover" /> : <span className="grid size-full place-items-center text-st-muted"><ImageOff className="size-5" /></span>}
                </Link>
                <div className="flex min-w-0 flex-1 flex-col">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <Link href={href} className="line-clamp-2 font-medium hover:underline">{l.title}</Link>
                      {l.variant && <p className="mt-0.5 text-sm text-st-muted">{l.variant}</p>}
                      <p className="mt-1 text-sm tabular-nums">{formatINR(price)} <span className="text-st-muted">each</span>{p && p.unitPricePaise !== l.pricePaise && <span className="ml-2 text-xs text-amber-600">price updated</span>}</p>
                    </div>
                    <p className="shrink-0 font-bold tabular-nums">{formatINR(price * l.qty)}</p>
                  </div>
                  {p?.problem && <p className="mt-2 inline-flex items-center gap-1.5 text-sm font-medium text-rose-600"><AlertCircle className="size-4" /> {p.problem}</p>}
                  {!p?.problem && p?.warning && <p className="mt-2 inline-flex items-center gap-1.5 text-sm font-medium text-amber-600"><AlertCircle className="size-4" /> {p.warning} — the seller will confirm</p>}
                  <div className="mt-auto flex items-center justify-between pt-3">
                    <Stepper size="sm" value={l.qty} min={1} max={100000} onChange={(q) => cart.setQty(l.productId, l.nodeId, q)} />
                    <button onClick={() => cart.remove(l.productId, l.nodeId)} className="inline-flex items-center gap-1.5 text-sm text-st-muted hover:text-rose-600"><Trash2 className="size-4" /> Remove</button>
                  </div>
                </div>
              </li>
            )
          })}
        </ul>
        <aside className="h-fit rounded-st-lg border border-st-border bg-st-card p-5 lg:sticky lg:top-24">
          <h2 className="mb-4 font-bold">Summary</h2>
          {data ? <Summary data={data} note="Catalog prices. The seller confirms the final price on your order." /> : <div className="grid place-items-center py-8">{loading ? <Spinner className="text-st-muted" /> : null}</div>}
          {problems.length > 0 && <p className="mt-4 rounded-st bg-rose-500/10 px-3 py-2 text-sm text-rose-600">Fix {problems.length === 1 ? 'the item' : `${problems.length} items`} marked in red to continue.</p>}
          <button onClick={() => (loggedIn ? start() : setLogin(true))} disabled={!data || problems.length > 0 || busy}
            className="mt-5 flex h-12 w-full items-center justify-center gap-2 rounded-st bg-st-primary font-semibold text-st-on-primary shadow-lg shadow-st-primary/20 transition hover:brightness-110 disabled:opacity-50">
            {busy ? <Spinner /> : <Share2 className="size-5" />} Share
          </button>
          <p className="mt-3 flex gap-2 text-xs text-st-muted"><MessageCircleQuestion className="mt-0.5 size-4 shrink-0" /> Sharing makes your order and sends it to the seller. The seller confirms prices, then you confirm the order.</p>
        </aside>
      </div>
      <StoreDialog open={login} onClose={() => setLogin(false)} title="Verify your mobile">
        <p className="mb-5 text-sm text-st-muted">One time only — after this you stay logged in on this phone.</p>
        <OtpLogin compact onDone={() => { setLogin(false); start() }} />
      </StoreDialog>
    </div>
  )
}
