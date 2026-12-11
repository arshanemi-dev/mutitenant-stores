import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { ArrowRight, ExternalLink, FileText, StickyNote } from 'lucide-react'
import { getDb } from '@/lib/server/db'
import { getStorefront } from '@/lib/server/repos/stores'
import { currentCustomer } from '@/lib/server/storefront'
import { adminOrderUrl, getOrder } from '@/lib/server/repos/orders'
import { checkQuoteSig } from '@/lib/server/bills/share'
import { formatDate } from '@/lib/shared/text'
import { StoreStatus } from '@/components/store/StoreStatus'
import { OrderLines, shownLine, shownTotals, Totals } from '@/components/store/OrderLines'

export const metadata: Metadata = { title: 'Quotation', robots: { index: false, follow: false }, referrer: 'no-referrer' }

// The link buyers and sellers share: /q/{orderId}.{signature}. Read-only for anyone who has it.
export default async function QuotePage({ params }: { params: Promise<{ site: string; token: string }> }) {
  const { site, token } = await params
  const m = /^([0-9a-f-]{36})\.([0-9a-f]{32})$/.exec(token)
  const sf = await getStorefront(decodeURIComponent(site))
  if (!m || !sf) notFound()
  const db = await getDb()
  const o = await getOrder(db, sf.store.id, m[1])
  if (!o || !checkQuoteSig(m[1], o.order.share_salt, m[2])) notFound()
  const { order, items, invoice } = o
  const viewer = await currentCustomer(sf.store.id)
  const mine = viewer?.id === order.customer_id
  const b = order.buyer_snapshot ?? {}
  const pending = order.status === 'pending'
  return (
    <div className="mx-auto max-w-4xl px-4 py-8 sm:px-6 sm:py-10">
      <div className="rounded-st-lg border border-st-border bg-st-card">
        <div className="flex flex-wrap items-start justify-between gap-4 border-b border-st-border p-5 sm:p-6">
          <div>
            <p className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.16em] text-st-muted"><FileText className="size-4" /> {pending ? 'Quotation' : 'Order'}</p>
            <h1 className="mt-1 flex flex-wrap items-center gap-2 text-2xl font-bold tracking-tight">{order.order_no} <StoreStatus status={order.status} /></h1>
            <p className="mt-1 text-sm text-st-muted">{sf.company.companyName} · updated {formatDate(order.updated_at, true)}</p>
          </div>
          <div className="text-right text-sm">
            {(b.companyName || b.contactName) && <><p className="text-xs uppercase tracking-wide text-st-muted">For</p><p className="font-semibold">{b.companyName || b.contactName}</p></>}
            {invoice && <p className="mt-1 text-st-muted">Bill {invoice.invoice_no}</p>}
          </div>
        </div>
        {order.seller_note && <p className="flex gap-2 border-b border-st-border bg-st-accent/10 px-5 py-3 text-sm sm:px-6"><StickyNote className="mt-0.5 size-4 shrink-0" /> <span className="whitespace-pre-line">{order.seller_note}</span></p>}
        <OrderLines lines={items.map(shownLine)} />
        <div className="border-t border-st-border bg-st-surface p-5 sm:p-6">
          <div className="ml-auto max-w-sm"><Totals t={shownTotals(order)} estimate={pending ? 'GST is final when the buyer confirms with their delivery state.' : undefined} /></div>
        </div>
      </div>
      <div className="mt-6 flex flex-wrap items-center justify-between gap-3">
        {mine ? (
          <Link href={`/orders/${order.id}`} className="inline-flex h-11 items-center gap-2 rounded-st bg-st-primary px-5 font-semibold text-st-on-primary">{pending ? 'Open your order to change or confirm' : 'Open your order'} <ArrowRight className="size-4" /></Link>
        ) : (
          <Link href="/" className="inline-flex h-11 items-center gap-2 rounded-st border border-st-border bg-st-card px-5 font-medium">Visit {sf.settings.profile.displayName || sf.store.name} <ArrowRight className="size-4" /></Link>
        )}
        <a href={adminOrderUrl(sf.store, order.id)} className="inline-flex items-center gap-1.5 text-sm text-st-muted hover:text-st-text">Seller? Manage this order <ExternalLink className="size-3.5" /></a>
      </div>
    </div>
  )
}
