import Link from 'next/link'
import { notFound, redirect } from 'next/navigation'
import { ArrowLeft, CheckCircle2, Download, FileText, MapPin, MessageCircle } from 'lucide-react'
import { getDb } from '@/lib/server/db'
import { getStorefront } from '@/lib/server/repos/stores'
import { currentCustomer } from '@/lib/server/storefront'
import { billShareUrl, getOrder } from '@/lib/server/repos/orders'
import { formatINR } from '@/lib/shared/money'
import { formatDate } from '@/lib/shared/text'
import { stateName } from '@/lib/shared/gstin'
import { StoreStatus } from '@/components/store/StoreStatus'

export const metadata = { title: 'Order' }

const STEPS = ['placed', 'confirmed', 'packed', 'dispatched', 'delivered']

export default async function OrderPage({ params, searchParams }: { params: Promise<{ site: string; id: string }>; searchParams: Promise<{ placed?: string }> }) {
  const { site, id } = await params
  const { placed } = await searchParams
  const sf = await getStorefront(decodeURIComponent(site))
  if (!sf) notFound()
  const c = await currentCustomer(sf.store.id)
  if (!c) redirect(`/login?next=/orders/${id}`)
  const db = await getDb()
  const o = await getOrder(db, sf.store.id, id)
  if (!o || o.order.customer_id !== c.id) notFound()
  const { order, items, invoice, paidPaise } = o
  const share = await billShareUrl(db, sf.store, id)
  const wa = share ? `https://wa.me/?text=${encodeURIComponent(`${invoice?.title ?? 'Bill'} ${order.order_no} from ${order.seller_snapshot.companyName} — ${formatINR(Number(order.total_paise))}\n${share}`)}` : null
  const step = STEPS.indexOf(order.status)
  const b = order.buyer_snapshot
  const addr = (a: any) => [a.address1, a.address2, `${a.city} ${a.pincode}`, stateName(a.stateCode)].filter(Boolean).join(', ')
  return (
    <div className="mx-auto max-w-4xl px-4 py-8 sm:px-6 sm:py-10">
      {placed ? (
        <div className="mb-8 animate-pop-in rounded-st-lg border border-emerald-500/30 bg-emerald-500/10 p-6 text-center sm:p-8">
          <CheckCircle2 className="mx-auto size-12 text-emerald-500" />
          <h1 className="mt-3 text-2xl font-bold">Thank you! Your order is placed.</h1>
          <p className="mt-2 text-st-muted">Bill <b className="text-st-text">{order.order_no}</b> for <b className="text-st-text">{formatINR(Number(order.total_paise))}</b> is ready, and the seller has it on WhatsApp.</p>
        </div>
      ) : (
        <Link href="/orders" className="mb-5 inline-flex items-center gap-1.5 text-sm text-st-muted hover:text-st-text"><ArrowLeft className="size-4" /> My orders</Link>
      )}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h2 className="flex flex-wrap items-center gap-2 text-xl font-bold">{order.order_no} <StoreStatus status={order.status} /></h2>
          <p className="mt-1 text-sm text-st-muted">Placed {formatDate(order.placed_at, true)}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <a href={`/api/store/orders/${id}/bill`} target="_blank" className="inline-flex h-10 items-center gap-2 rounded-st border border-st-border bg-st-card px-4 text-sm font-medium hover:border-st-primary"><FileText className="size-4" /> View bill</a>
          <a href={`/api/store/orders/${id}/bill?download=1`} className="inline-flex h-10 items-center gap-2 rounded-st bg-st-primary px-4 text-sm font-semibold text-st-on-primary"><Download className="size-4" /> Download</a>
          {wa && <a href={wa} target="_blank" rel="noopener" className="inline-flex h-10 items-center gap-2 rounded-st bg-[#25D366] px-4 text-sm font-semibold text-white"><MessageCircle className="size-4" /> Share</a>}
        </div>
      </div>

      {step >= 0 && (
        <ol className="mt-8 grid grid-cols-5 gap-2" aria-label="Order progress">
          {STEPS.map((s, i) => (
            <li key={s} className="text-center">
              <div className={`h-1.5 rounded-full ${i <= step ? 'bg-st-primary' : 'bg-st-border'}`} />
              <p className={`mt-2 text-[11px] font-medium capitalize sm:text-xs ${i <= step ? 'text-st-text' : 'text-st-muted'}`}>{s}</p>
            </li>
          ))}
        </ol>
      )}

      <div className="mt-8 grid gap-6 md:grid-cols-[1fr_280px]">
        <div className="overflow-hidden rounded-st-lg border border-st-border bg-st-card">
          <ul className="divide-y divide-st-border">
            {items.map((it: any) => (
              <li key={it.id} className="flex items-start justify-between gap-4 px-5 py-4">
                <div className="min-w-0"><p className="font-medium">{it.title}</p><p className="text-sm text-st-muted">{it.variant_label ? `${it.variant_label} · ` : ''}{it.qty} × {formatINR(Number(it.unit_price_paise))}</p></div>
                <p className="shrink-0 font-semibold tabular-nums">{formatINR(Number(it.total_paise))}</p>
              </li>
            ))}
          </ul>
          <div className="space-y-2 border-t border-st-border bg-st-surface px-5 py-4 text-sm">
            <Row k="Taxable value" v={Number(order.subtotal_paise)} />
            {Number(order.igst_paise) > 0 ? <Row k="IGST" v={Number(order.igst_paise)} /> : Number(order.cgst_paise) > 0 && <><Row k="CGST" v={Number(order.cgst_paise)} /><Row k="SGST" v={Number(order.sgst_paise)} /></>}
            {Number(order.round_off_paise) !== 0 && <Row k="Round off" v={Number(order.round_off_paise)} />}
            <div className="flex justify-between border-t border-st-border pt-2 text-base font-bold"><span>Total</span><span className="tabular-nums">{formatINR(Number(order.total_paise))}</span></div>
            {!['cancelled', 'returned'].includes(order.status) && paidPaise > 0 && <Row k="Paid" v={paidPaise} />}
          </div>
        </div>
        <div className="space-y-4 text-sm">
          <div className="rounded-st-lg border border-st-border bg-st-card p-4">
            <p className="text-xs font-semibold uppercase tracking-wide text-st-muted">Billed to</p>
            <p className="mt-2 font-semibold">{b.companyName}</p>
            <p className="text-st-muted">{b.contactName}{b.gstin ? ` · ${b.gstin}` : ''}</p>
            <p className="mt-2 flex gap-2 text-st-muted"><MapPin className="mt-0.5 size-4 shrink-0" /> {addr(b.billing)}</p>
            {!b.sameAsBilling && <p className="mt-2 text-st-muted"><span className="text-xs font-semibold uppercase">Ship to: </span>{addr(b.shipping)}</p>}
          </div>
          {!['cancelled', 'returned'].includes(order.status) && (
            <div className="rounded-st-lg border border-st-border bg-st-card p-4">
              <p className="text-xs font-semibold uppercase tracking-wide text-st-muted">Payment</p>
              <div className="mt-2"><StoreStatus status={order.payment_status} /></div>
              {order.seller_snapshot.bill?.upiId && order.payment_status !== 'paid' && <p className="mt-2 text-st-muted">Pay by UPI to <b className="text-st-text">{order.seller_snapshot.bill.upiId}</b> — the QR code is on the bill.</p>}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

const Row = ({ k, v }: { k: string; v: number }) => <div className="flex justify-between text-st-muted"><span>{k}</span><span className="tabular-nums text-st-text">{formatINR(v)}</span></div>
