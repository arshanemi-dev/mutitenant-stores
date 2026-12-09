import Link from 'next/link'
import { notFound } from 'next/navigation'
import { ArrowLeft, Building2, MapPin, Phone, StickyNote } from 'lucide-react'
import { pageStoreAdmin } from '@/lib/server/auth/guards'
import { getDb } from '@/lib/server/db'
import { billShareUrl, getOrder } from '@/lib/server/repos/orders'
import { formatINR } from '@/lib/shared/money'
import { formatDate } from '@/lib/shared/text'
import { stateName } from '@/lib/shared/gstin'
import { ORDER_FLOW, type OrderStatus } from '@/lib/shared/schemas'
import { Card, CardBody, CardHeader, PageHeader } from '@/components/ui/Card'
import { StatusBadge } from '@/components/ui/Badge'
import { OrderActions } from './OrderActions'

export default async function OrderDetail({ params }: { params: Promise<{ store: string; id: string }> }) {
  const { store: slug, id } = await params
  const { store } = await pageStoreAdmin(slug)
  const db = await getDb()
  const o = await getOrder(db, store.id, id)
  if (!o) notFound()
  const { order, items, events, invoice, allocations, paidPaise } = o
  const buyer = order.buyer_snapshot
  const base = `/admin/${store.slug}`
  const share = await billShareUrl(db, store, id)
  const live = !['cancelled', 'returned'].includes(order.status)
  const due = live ? Math.max(0, Number(order.total_paise) - paidPaise) : 0
  const addr = (a: any) => [a.address1, a.address2, `${a.city} ${a.pincode}`, stateName(a.stateCode)].filter(Boolean).join(', ')
  return (
    <>
      <PageHeader
        back={<Link href={`${base}/orders`} className="inline-flex items-center gap-1 text-sm text-zinc-500 hover:text-zinc-900"><ArrowLeft className="size-4" /> Orders</Link>}
        title={<span className="flex flex-wrap items-center gap-3">{order.order_no} <StatusBadge status={order.status} />{live && <StatusBadge status={order.payment_status} />}</span>}
        description={`Placed ${formatDate(order.placed_at, true)} · ${invoice?.title ?? 'Bill'}`}
        actions={<OrderActions storeSlug={store.slug} orderId={id} status={order.status} next={ORDER_FLOW[order.status as OrderStatus]} shareUrl={share} orderNo={order.order_no} totalText={formatINR(Number(order.total_paise))} customerMobile={buyer.mobile} />}
      />
      <div className="grid gap-6 xl:grid-cols-[1fr_360px]">
        <div className="space-y-6">
          <Card>
            <CardHeader title={`${items.length} item${items.length === 1 ? '' : 's'}`} />
            <ul className="divide-y divide-zinc-100">
              {items.map((it: any) => (
                <li key={it.id} className="flex items-start gap-4 px-5 py-3.5">
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium text-zinc-900">{it.title}</p>
                    <p className="text-xs text-zinc-500">{it.variant_label ? `${it.variant_label} · ` : ''}SKU {it.sku}{it.hsn ? ` · HSN ${it.hsn}` : ''} · GST {Number(it.gst_rate)}%</p>
                  </div>
                  <p className="text-sm tabular-nums text-zinc-600">{it.qty} × {formatINR(Number(it.unit_price_paise))}</p>
                  <p className="w-28 text-right text-sm font-semibold tabular-nums">{formatINR(Number(it.total_paise))}</p>
                </li>
              ))}
            </ul>
            <div className="space-y-1.5 border-t border-zinc-100 bg-zinc-50/50 px-5 py-4 text-sm">
              <Line k="Taxable value" v={formatINR(Number(order.subtotal_paise))} />
              {Number(order.igst_paise) > 0 ? <Line k="IGST" v={formatINR(Number(order.igst_paise))} /> : <><Line k="CGST" v={formatINR(Number(order.cgst_paise))} /><Line k="SGST" v={formatINR(Number(order.sgst_paise))} /></>}
              {Number(order.round_off_paise) !== 0 && <Line k="Round off" v={formatINR(Number(order.round_off_paise))} />}
              <div className="flex justify-between border-t border-zinc-200 pt-2 text-base font-semibold"><span>Total</span><span className="tabular-nums">{formatINR(Number(order.total_paise))}</span></div>
              {live && <Line k="Received" v={formatINR(paidPaise)} />}
              {due > 0 && <div className="flex justify-between font-semibold text-rose-600"><span>Balance due</span><span className="tabular-nums">{formatINR(due)}</span></div>}
            </div>
          </Card>
          <Card>
            <CardHeader title="Timeline" />
            <CardBody>
              <ol className="relative space-y-5 border-l border-zinc-200 pl-6">
                {events.map((e: any) => (
                  <li key={e.id} className="relative">
                    <span className="absolute -left-[29px] top-1 size-3 rounded-full border-2 border-white bg-indigo-500 ring-1 ring-indigo-200" />
                    <p className="text-sm font-medium text-zinc-900"><StatusBadge status={e.to_status} /> <span className="ml-1 text-xs font-normal text-zinc-500">{formatDate(e.created_at, true)} · by {e.actor_type}</span></p>
                    {e.note && <p className="mt-1 text-sm text-zinc-600">{e.note}</p>}
                  </li>
                ))}
                {allocations.map((a: any) => (
                  <li key={a.id} className="relative">
                    <span className="absolute -left-[29px] top-1 size-3 rounded-full border-2 border-white bg-emerald-500 ring-1 ring-emerald-200" />
                    <p className="text-sm text-zinc-800">Payment {formatINR(Number(a.amount_paise))} · {a.mode.toUpperCase()}{a.reference ? ` · ${a.reference}` : ''} <span className="text-xs text-zinc-500">({formatDate(a.received_on)})</span></p>
                  </li>
                ))}
              </ol>
            </CardBody>
          </Card>
        </div>
        <div className="space-y-6">
          <Card>
            <CardHeader title="Customer" action={<Link href={`${base}/customers/${order.customer_id}`} className="text-sm font-medium text-indigo-600 hover:text-indigo-500">Open</Link>} />
            <CardBody className="space-y-3 text-sm">
              <p className="flex gap-2.5"><Building2 className="mt-0.5 size-4 shrink-0 text-zinc-400" /><span><b className="font-semibold text-zinc-900">{buyer.companyName}</b><br />{buyer.contactName}{buyer.gstin && <><br /><span className="font-mono text-xs">GSTIN {buyer.gstin}</span></>}</span></p>
              {(buyer.mobile || buyer.email) && <p className="flex gap-2.5"><Phone className="mt-0.5 size-4 shrink-0 text-zinc-400" /><span>{[buyer.mobile, buyer.email].filter(Boolean).join(' · ')}</span></p>}
              <p className="flex gap-2.5"><MapPin className="mt-0.5 size-4 shrink-0 text-zinc-400" /><span><span className="text-xs font-medium uppercase text-zinc-500">Billing</span><br />{addr(buyer.billing)}{!buyer.sameAsBilling && <><br /><span className="mt-2 inline-block text-xs font-medium uppercase text-zinc-500">Shipping</span><br />{addr(buyer.shipping)}</>}</span></p>
              {order.notes && <p className="flex gap-2.5 rounded-lg bg-amber-50 p-3 text-amber-900"><StickyNote className="mt-0.5 size-4 shrink-0" /><span>{order.notes}</span></p>}
            </CardBody>
          </Card>
          <Card>
            <CardHeader title="Bill" />
            <CardBody className="space-y-2 text-sm">
              <Line k="Number" v={invoice?.invoice_no ?? '—'} />
              <Line k="Place of supply" v={`${stateName(order.place_of_supply)} (${order.place_of_supply})`} />
              <Line k="Prices" v={order.price_mode === 'inclusive' ? 'GST included' : 'GST extra'} />
            </CardBody>
          </Card>
        </div>
      </div>
    </>
  )
}

const Line = ({ k, v }: { k: string; v: string }) => <div className="flex justify-between gap-3"><span className="text-zinc-500">{k}</span><span className="tabular-nums text-zinc-800">{v}</span></div>
