import Link from 'next/link'
import { notFound, redirect } from 'next/navigation'
import { ArrowLeft, CheckCircle2, Clock, Download, FileText, MapPin, MessageCircle, StickyNote } from 'lucide-react'
import { getDb } from '@/lib/server/db'
import { getStorefront } from '@/lib/server/repos/stores'
import { currentCustomer } from '@/lib/server/storefront'
import { getAddresses } from '@/lib/server/repos/customers'
import { billShareUrl, getOrder, quoteShareUrl } from '@/lib/server/repos/orders'
import { formatINR } from '@/lib/shared/money'
import { formatDate } from '@/lib/shared/text'
import { stateName } from '@/lib/shared/gstin'
import { StoreStatus } from '@/components/store/StoreStatus'
import { OrderLines, shownLine, shownTotals, Totals } from '@/components/store/OrderLines'
import { OpenOrderView } from './OpenOrderView'

export const metadata = { title: 'Order' }

const STEPS = ['placed', 'confirmed', 'packed', 'dispatched', 'delivered']

export default async function OrderPage({ params, searchParams }: { params: Promise<{ site: string; id: string }>; searchParams: Promise<{ confirmed?: string; share?: string }> }) {
  const { site, id } = await params
  const sp = await searchParams
  const sf = await getStorefront(decodeURIComponent(site))
  if (!sf) notFound()
  const c = await currentCustomer(sf.store.id)
  if (!c) redirect(`/login?next=/orders/${id}`)
  const db = await getDb()
  const o = await getOrder(db, sf.store.id, id)
  if (!o || o.order.customer_id !== c.id) notFound()
  const { order, items, invoice, paidPaise } = o
  const lines = items.map(shownLine)
  const totals = shownTotals(order)

  if (order.status === 'pending') {
    const addr = await getAddresses(db, sf.store.id, c.id)
    return (
      <OpenOrderView
        order={{ id, orderNo: order.order_no, version: order.version, sellerNote: order.seller_note, updatedAt: new Date(order.updated_at).toISOString() }}
        lines={items.map((i: any) => ({ ...shownLine(i), productId: i.product_id, nodeId: i.node_id, stock: i.node_id ? (i.node_stock == null ? null : Number(i.node_stock)) : (i.product_stock == null ? null : Number(i.product_stock)) }))}
        totals={totals}
        shareUrl={(await quoteShareUrl(db, sf.store, id))!}
        storeName={sf.settings.profile.displayName || sf.store.name}
        storeWhatsapp={sf.settings.profile.contactWhatsapp || sf.company.mobile}
        autoShare={sp.share === '1'}
        buyer={{
          companyName: c.company_name ?? '', contactName: c.name ?? '', gstin: c.gstin ?? '', email: c.email ?? '', mobile: c.mobile ?? c.email ?? '',
          billing: addr.billing, shipping: addr.shipping,
        }}
      />
    )
  }

  const bill = await billShareUrl(db, sf.store, id)
  const wa = bill ? `https://wa.me/?text=${encodeURIComponent(`${invoice?.title ?? 'Bill'} ${invoice?.invoice_no} from ${order.seller_snapshot.companyName} — ${formatINR(Number(order.total_paise))}\n${bill}`)}` : null
  const step = STEPS.indexOf(order.status)
  const b = order.buyer_snapshot
  const addr = (a: any) => (a ? [a.address1, a.address2, `${a.city} ${a.pincode}`, stateName(a.stateCode)].filter(Boolean).join(', ') : '')
  return (
    <div className="mx-auto max-w-4xl px-4 py-8 sm:px-6 sm:py-10">
      {sp.confirmed ? (
        <div className="mb-8 animate-pop-in rounded-st-lg border border-emerald-500/30 bg-emerald-500/10 p-6 text-center sm:p-8">
          <CheckCircle2 className="mx-auto size-12 text-emerald-500" />
          <h1 className="mt-3 text-2xl font-bold">Thank you! Your order is placed.</h1>
          <p className="mx-auto mt-2 max-w-lg text-st-muted">Order <b className="text-st-text">{order.order_no}</b> for <b className="text-st-text">{formatINR(Number(order.total_paise))}</b> is with the seller now. Please wait — the seller will contact you soon and share your bill here and on WhatsApp.</p>
        </div>
      ) : (
        <Link href="/orders" className="mb-5 inline-flex items-center gap-1.5 text-sm text-st-muted hover:text-st-text"><ArrowLeft className="size-4" /> My orders</Link>
      )}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h2 className="flex flex-wrap items-center gap-2 text-xl font-bold">{order.order_no} <StoreStatus status={order.status} /></h2>
          <p className="mt-1 text-sm text-st-muted">Placed {formatDate(order.placed_at, true)}{invoice ? ` · Bill ${invoice.invoice_no}` : ''}</p>
        </div>
        {invoice ? (
          <div className="flex flex-wrap gap-2">
            <a href={`/api/store/orders/${id}/bill`} target="_blank" className="inline-flex h-10 items-center gap-2 rounded-st border border-st-border bg-st-card px-4 text-sm font-medium hover:border-st-primary"><FileText className="size-4" /> View bill</a>
            <a href={`/api/store/orders/${id}/bill?download=1`} className="inline-flex h-10 items-center gap-2 rounded-st bg-st-primary px-4 text-sm font-semibold text-st-on-primary"><Download className="size-4" /> Download</a>
            {wa && <a href={wa} target="_blank" rel="noopener" className="inline-flex h-10 items-center gap-2 rounded-st bg-[#25D366] px-4 text-sm font-semibold text-white"><MessageCircle className="size-4" /> Share</a>}
          </div>
        ) : !['cancelled', 'returned'].includes(order.status) && (
          <p className="inline-flex items-center gap-2 rounded-st bg-amber-500/10 px-3 py-2 text-sm text-amber-800"><Clock className="size-4" /> The seller will share your bill soon</p>
        )}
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

      <div className="mt-8 grid gap-6 md:grid-cols-[1fr_300px]">
        <div className="overflow-hidden rounded-st-lg border border-st-border bg-st-card">
          <OrderLines lines={lines} />
          <div className="border-t border-st-border bg-st-surface px-5 py-4">
            <Totals t={totals} />
            {invoice && !['cancelled', 'returned'].includes(order.status) && paidPaise > 0 && <div className="mt-2 flex justify-between text-sm text-st-muted"><span>Paid</span><span className="tabular-nums text-st-text">{formatINR(paidPaise)}</span></div>}
          </div>
        </div>
        <div className="space-y-4 text-sm">
          {order.seller_note && <div className="rounded-st-lg border border-st-border bg-st-card p-4"><p className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-st-muted"><StickyNote className="size-4" /> From the seller</p><p className="mt-2 whitespace-pre-line">{order.seller_note}</p></div>}
          <div className="rounded-st-lg border border-st-border bg-st-card p-4">
            <p className="text-xs font-semibold uppercase tracking-wide text-st-muted">Billed to</p>
            <p className="mt-2 font-semibold">{b.companyName}</p>
            <p className="text-st-muted">{b.contactName}{b.gstin ? ` · ${b.gstin}` : ''}</p>
            {b.billing && <p className="mt-2 flex gap-2 text-st-muted"><MapPin className="mt-0.5 size-4 shrink-0" /> {addr(b.billing)}</p>}
            {!b.sameAsBilling && b.shipping && <p className="mt-2 text-st-muted"><span className="text-xs font-semibold uppercase">Ship to: </span>{addr(b.shipping)}</p>}
          </div>
          {invoice && !['cancelled', 'returned'].includes(order.status) && (
            <div className="rounded-st-lg border border-st-border bg-st-card p-4">
              <p className="text-xs font-semibold uppercase tracking-wide text-st-muted">Payment</p>
              <div className="mt-2"><StoreStatus status={order.payment_status} /></div>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
