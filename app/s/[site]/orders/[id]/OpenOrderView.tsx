'use client'

import { useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { AlertCircle, Check, CheckCircle2, Info, Pencil, Plus, Share2, StickyNote, Trash2 } from 'lucide-react'
import { api, ApiClientError, errorText, fieldErrors } from '@/lib/client/api'
import { formatINR } from '@/lib/shared/money'
import { formatDate } from '@/lib/shared/text'
import { useCart } from '@/components/store/Cart'
import { Stepper } from '@/components/store/Stepper'
import { ShareSheet } from '@/components/store/ShareSheet'
import { StoreDialog } from '@/components/store/StoreDialog'
import { StoreStatus } from '@/components/store/StoreStatus'
import { LineThumb, PriceLine, Totals, type ShownLine, type ShownTotals } from '@/components/store/OrderLines'
import { addrLine, BuyerDetailsForm, buyerPayload, detailsComplete, toAddr, type BuyerDetails } from '@/components/store/BuyerDetailsForm'
import { Spinner } from '@/components/ui/Spinner'
import { useToast } from '@/components/ui/Toast'

type Line = ShownLine & { productId: string; nodeId: string | null; stock: number | null }

export function OpenOrderView({ order, lines, totals, shareUrl, storeName, storeWhatsapp, autoShare, buyer }: {
  order: { id: string; orderNo: string; version: number; sellerNote: string | null; updatedAt: string }
  lines: Line[]; totals: ShownTotals; shareUrl: string; storeName: string; storeWhatsapp: string | null; autoShare: boolean
  buyer: { companyName: string; contactName: string; gstin: string; email: string; mobile: string; billing: any; shipping: any }
}) {
  const router = useRouter()
  const toast = useToast()
  const cart = useCart()
  const [share, setShare] = useState(false)
  const [confirm, setConfirm] = useState(false)
  const [details, setDetails] = useState<BuyerDetails>(() => ({
    companyName: buyer.companyName, contactName: buyer.contactName, gstin: buyer.gstin, email: buyer.email,
    billing: toAddr(buyer.billing), sameAsBilling: !buyer.shipping, shipping: toAddr(buyer.shipping),
  }))
  const [editDetails, setEditDetails] = useState(() => !detailsComplete({ companyName: buyer.companyName, contactName: buyer.contactName, gstin: buyer.gstin, email: buyer.email, billing: toAddr(buyer.billing), sameAsBilling: !buyer.shipping, shipping: toAddr(buyer.shipping) }))
  const [notes, setNotes] = useState('')
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)
  const firstSync = useRef(cart.syncs)

  // Every saved change: fetch fresh totals (and the new version) from the server.
  useEffect(() => {
    if (cart.syncs === firstSync.current) return
    if (cart.ready && !cart.open) { router.replace('/cart'); return }
    router.refresh()
  }, [cart.syncs, cart.open, cart.ready, router])

  useEffect(() => {
    if (!autoShare) return
    openShare()
    router.replace(`/orders/${order.id}`, { scroll: false })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  function openShare() {
    setShare(true)
    api(`/api/store/orders/${order.id}/share`, { body: {} }).catch(() => undefined) // tells the seller about this version
  }

  async function place() {
    if (!detailsComplete(details)) { setEditDetails(true); toast.error('Please fill in the details marked *'); return }
    setBusy(true); setErrors({})
    try {
      await api(`/api/store/orders/${order.id}/confirm`, { body: { version: order.version, buyer: buyerPayload(details), notes: notes || undefined } })
      setConfirm(false)
      router.replace(`/orders/${order.id}?confirmed=1`)
      router.refresh()
    } catch (e) {
      setErrors(fieldErrors(e))
      if (Object.keys(fieldErrors(e)).length) setEditDetails(true)
      toast.error('Not confirmed', errorText(e))
      if (e instanceof ApiClientError && e.code === 'STALE') { setConfirm(false); router.refresh() }
      setBusy(false)
    }
  }

  const qty = (l: Line) => cart.qtyOf(l.productId, l.nodeId) || l.qty
  const shown = lines.filter((l) => cart.qtyOf(l.productId, l.nodeId) > 0 || !cart.open)
  const shareText = `Order ${order.orderNo} · ${storeName} · ${formatINR(totals.totalPaise)}`

  return (
    <div className="mx-auto max-w-5xl px-4 py-8 pb-32 sm:px-6 sm:py-10 lg:pb-10">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="flex flex-wrap items-center gap-2 text-2xl font-bold tracking-tight">Your order {order.orderNo} <StoreStatus status="pending" /></h1>
          <p className="mt-2 max-w-2xl text-sm text-st-muted">Add more from the catalog or change quantities here — the seller sees every change. Share it to get the seller’s price, then confirm when you’re ready.</p>
        </div>
        <p className="inline-flex items-center gap-2 text-xs text-st-muted">
          {cart.saving ? <><Spinner className="size-3.5" /> Saving…</> : <><Check className="size-3.5 text-emerald-500" /> All changes saved</>}
        </p>
      </div>

      {order.sellerNote && (
        <div className="mt-6 flex gap-3 rounded-st-lg border border-st-accent/40 bg-st-accent/10 p-4 text-sm">
          <StickyNote className="mt-0.5 size-4 shrink-0" />
          <div><p className="font-semibold">Note from {storeName}</p><p className="mt-1 whitespace-pre-line text-st-muted">{order.sellerNote}</p></div>
        </div>
      )}

      <div className="mt-6 grid gap-6 lg:grid-cols-[1fr_360px]">
        <div className="overflow-hidden rounded-st-lg border border-st-border bg-st-card">
          <ul className={`divide-y divide-st-border transition-opacity ${cart.saving ? 'opacity-70' : ''}`}>
            {shown.map((l) => {
              const q = qty(l)
              const short = l.stock !== null && l.stock < q
              return (
                <li key={l.id} className="flex gap-4 p-4">
                  <LineThumb src={l.image} alt={l.title} href={l.slug ? `/p/${l.slug}` : null} />
                  <div className="flex min-w-0 flex-1 flex-col">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="font-medium leading-snug">{l.title}</p>
                        {l.variant && <p className="mt-0.5 text-sm text-st-muted">{l.variant}</p>}
                      </div>
                      <p className="shrink-0 text-right font-bold tabular-nums">{formatINR(l.totalPaise)}</p>
                    </div>
                    <PriceLine l={{ ...l, qty: q }} />
                    {short && <p className="mt-1.5 inline-flex items-center gap-1.5 text-xs font-medium text-amber-600"><AlertCircle className="size-3.5" /> Only {Math.max(0, l.stock!)} in stock — the seller will confirm</p>}
                    <div className="mt-auto flex items-center justify-between pt-3">
                      <Stepper size="sm" value={q} min={1} max={100000} onChange={(n) => cart.setQty(l.productId, l.nodeId, n)} />
                      <button onClick={() => cart.remove(l.productId, l.nodeId)} className="inline-flex items-center gap-1.5 text-sm text-st-muted hover:text-rose-600"><Trash2 className="size-4" /> Remove</button>
                    </div>
                  </div>
                </li>
              )
            })}
          </ul>
          <Link href="/" className="flex items-center justify-center gap-2 border-t border-st-border px-4 py-3.5 text-sm font-medium text-st-primary hover:bg-st-primary/5"><Plus className="size-4" /> Add more products</Link>
        </div>

        <aside className="h-fit space-y-4 lg:sticky lg:top-24">
          <div className="rounded-st-lg border border-st-border bg-st-card p-5">
            <Totals t={totals} estimate="GST is worked out for your delivery state when you confirm." />
            <p className="mt-3 text-xs text-st-muted">Last updated {formatDate(order.updatedAt, true)}</p>
            <div className="mt-5 hidden gap-3 lg:grid">
              <button onClick={openShare} className="flex h-12 items-center justify-center gap-2 rounded-st border-2 border-st-primary font-semibold text-st-primary transition hover:bg-st-primary/5"><Share2 className="size-5" /> Share</button>
              <button onClick={() => setConfirm(true)} disabled={cart.saving || !shown.length} className="flex h-12 items-center justify-center gap-2 rounded-st bg-st-primary font-semibold text-st-on-primary shadow-lg shadow-st-primary/25 transition hover:brightness-110 disabled:opacity-50"><CheckCircle2 className="size-5" /> Confirm order</button>
            </div>
          </div>
          <p className="flex gap-2 px-1 text-xs text-st-muted"><Info className="mt-0.5 size-4 shrink-0" /> No payment now. After you confirm, the seller makes your bill and shares it with you.</p>
        </aside>
      </div>

      {/* Phone action bar */}
      <div className="fixed inset-x-0 bottom-0 z-30 border-t border-st-border bg-st-surface/95 px-4 py-3 backdrop-blur lg:hidden">
        <div className="mb-2 flex items-baseline justify-between"><span className="text-sm text-st-muted">Total</span><span className="text-lg font-bold tabular-nums">{formatINR(totals.totalPaise)}</span></div>
        <div className="grid grid-cols-2 gap-3">
          <button onClick={openShare} className="flex h-12 items-center justify-center gap-2 rounded-st border-2 border-st-primary font-semibold text-st-primary"><Share2 className="size-5" /> Share</button>
          <button onClick={() => setConfirm(true)} disabled={cart.saving || !shown.length} className="flex h-12 items-center justify-center gap-2 rounded-st bg-st-primary font-semibold text-st-on-primary disabled:opacity-50"><CheckCircle2 className="size-5" /> Confirm</button>
        </div>
      </div>

      <ShareSheet open={share} onClose={() => setShare(false)} url={shareUrl} text={shareText} whatsappTo={storeWhatsapp} whatsappLabel={`Send to ${storeName} on WhatsApp`} />

      <StoreDialog open={confirm} onClose={() => setConfirm(false)} title={`Confirm order ${order.orderNo}`} wide>
        <div className="space-y-5">
          <div className="flex items-baseline justify-between rounded-st bg-st-surface px-4 py-3">
            <span className="text-sm text-st-muted">{shown.length} product{shown.length === 1 ? '' : 's'} · total before your state’s GST</span>
            <span className="text-lg font-bold tabular-nums">{formatINR(totals.totalPaise)}</span>
          </div>
          {editDetails ? (
            <BuyerDetailsForm value={details} onChange={setDetails} errors={errors} />
          ) : (
            <div className="rounded-st-lg border border-st-border p-4 text-sm">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="font-semibold">{details.companyName}</p>
                  <p className="text-st-muted">{details.contactName}{details.gstin ? ` · GSTIN ${details.gstin}` : ''} · {buyer.mobile}</p>
                  <p className="mt-2 text-st-muted">{addrLine(details.billing)}</p>
                  {!details.sameAsBilling && <p className="mt-1 text-st-muted"><b className="text-st-text">Ship to:</b> {addrLine(details.shipping)}</p>}
                </div>
                <button onClick={() => setEditDetails(true)} className="inline-flex shrink-0 items-center gap-1 text-sm font-medium text-st-primary hover:underline"><Pencil className="size-3.5" /> Change</button>
              </div>
            </div>
          )}
          <label className="block">
            <span className="mb-1.5 block text-sm font-medium">Note for the seller <span className="font-normal text-st-muted">(optional)</span></span>
            <textarea rows={2} maxLength={500} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Transport, packing or delivery instructions"
              className="w-full rounded-st border border-st-border bg-st-bg px-3.5 py-2.5 text-[15px] outline-none focus:border-st-primary focus:ring-4 focus:ring-st-primary/15" />
          </label>
          <button onClick={place} disabled={busy || cart.saving} className="flex h-12 w-full items-center justify-center gap-2 rounded-st bg-st-primary font-semibold text-st-on-primary shadow-lg shadow-st-primary/25 transition hover:brightness-110 disabled:opacity-50">
            {busy ? <Spinner /> : <CheckCircle2 className="size-5" />} Confirm order
          </button>
          <p className="text-center text-xs text-st-muted">After you confirm, please wait — the seller will contact you and share your bill.</p>
        </div>
      </StoreDialog>
    </div>
  )
}
