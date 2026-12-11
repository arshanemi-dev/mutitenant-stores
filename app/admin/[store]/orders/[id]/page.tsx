import Link from 'next/link'
import { notFound } from 'next/navigation'
import { ArrowLeft, Building2, ExternalLink, ImageOff, MapPin, Phone, StickyNote } from 'lucide-react'
import { pageStoreAdmin } from '@/lib/server/auth/guards'
import { getDb } from '@/lib/server/db'
import { billShareUrl, getOrder, quoteShareUrl } from '@/lib/server/repos/orders'
import { suggestInvoiceNo } from '@/lib/server/repos/quotes'
import { getCompany, getStoreSettings } from '@/lib/server/repos/stores'
import { formatINR, paiseToInput } from '@/lib/shared/money'
import { formatDate } from '@/lib/shared/text'
import { stateName } from '@/lib/shared/gstin'
import { ORDER_FLOW, type OrderStatus } from '@/lib/shared/schemas'
import { Card, CardBody, CardHeader, Notice, PageHeader } from '@/components/ui/Card'
import { Badge, StatusBadge } from '@/components/ui/Badge'
import { OrderActions } from './OrderActions'
import { QuoteEditor } from './QuoteEditor'
import { InvoiceCard } from './InvoiceCard'

export const metadata = { title: 'Order' }

export default async function OrderDetail({ params }: { params: Promise<{ store: string; id: string }> }) {
  const { store: slug, id } = await params
  const { store } = await pageStoreAdmin(slug)
  const db = await getDb()
  const o = await getOrder(db, store.id, id)
  if (!o) notFound()
  const { order, items, events, invoice, allocations, paidPaise } = o
  const [settings, company, quoteUrl, billUrl] = await Promise.all([getStoreSettings(db, store), getCompany(db, store.admin_id), quoteShareUrl(db, store, id), billShareUrl(db, store, id)])
  const buyer = order.buyer_snapshot ?? {}
  const [customer] = await db.query<{ mobile: string | null; name: string; company_name: string | null }>('select mobile, name, company_name from customers where id = $1', [order.customer_id])
  const base = `/admin/${store.slug}`
  const pending = order.status === 'pending'
  const live = !['cancelled', 'returned'].includes(order.status)
  const due = live && invoice ? Math.max(0, Number(order.total_paise) - paidPaise) : 0
  const addr = (a: any) => (a ? [a.address1, a.address2, `${a.city} ${a.pincode}`, stateName(a.stateCode)].filter(Boolean).join(', ') : '')
  const who = buyer.companyName || customer?.company_name || customer?.name || customer?.mobile

  const customerCard = (
    <Card>
      <CardHeader title="Buyer" action={<Link href={`${base}/customers/${order.customer_id}`} className="text-sm font-medium text-indigo-600 hover:text-indigo-500">Open</Link>} />
      <CardBody className="space-y-3 text-sm">
        <p className="flex gap-2.5"><Building2 className="mt-0.5 size-4 shrink-0 text-zinc-400" /><span><b className="font-semibold text-zinc-900">{who || 'New buyer'}</b>{buyer.contactName && <><br />{buyer.contactName}</>}{buyer.gstin && <><br /><span className="font-mono text-xs">GSTIN {buyer.gstin}</span></>}</span></p>
        {((customer?.mobile && customer.mobile !== who) || buyer.email) && <p className="flex gap-2.5"><Phone className="mt-0.5 size-4 shrink-0 text-zinc-400" /><span>{[customer?.mobile, buyer.email].filter(Boolean).join(' · ')}</span></p>}
        {buyer.billing && <p className="flex gap-2.5"><MapPin className="mt-0.5 size-4 shrink-0 text-zinc-400" /><span><span className="text-xs font-medium uppercase text-zinc-500">Billing</span><br />{addr(buyer.billing)}{!buyer.sameAsBilling && buyer.shipping && <><br /><span className="mt-2 inline-block text-xs font-medium uppercase text-zinc-500">Shipping</span><br />{addr(buyer.shipping)}</>}</span></p>}
        {order.notes && <p className="flex gap-2.5 rounded-lg bg-amber-50 p-3 text-amber-900"><StickyNote className="mt-0.5 size-4 shrink-0" /><span>{order.notes}</span></p>}
      </CardBody>
    </Card>
  )
  const timeline = (
    <Card>
      <CardHeader title="Timeline" />
      <CardBody>
        <ol className="relative space-y-5 border-l border-zinc-200 pl-6">
          {events.map((e: any) => (
            <li key={e.id} className="relative">
              <span className="absolute -left-[29px] top-1 size-3 rounded-full border-2 border-white bg-indigo-500 ring-1 ring-indigo-200" />
              <p className="text-sm font-medium text-zinc-900"><StatusBadge status={e.to_status} /> <span className="ml-1 text-xs font-normal text-zinc-500">{formatDate(e.created_at, true)} · {e.actor_type === 'customer' ? 'buyer' : e.actor_type === 'admin' ? 'you' : e.actor_type}</span></p>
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
  )

  return (
    <>
      <PageHeader
        back={<Link href={`${base}/orders`} className="inline-flex items-center gap-1 text-sm text-zinc-500 hover:text-zinc-900"><ArrowLeft className="size-4" /> Orders</Link>}
        title={<span className="flex flex-wrap items-center gap-3">{order.order_no} <StatusBadge status={order.status} />{invoice && <Badge tone="indigo">Bill {invoice.invoice_no}</Badge>}{live && invoice && <StatusBadge status={order.payment_status} />}</span>}
        description={pending ? `Open order from ${who ?? 'a buyer'} · last change ${formatDate(order.updated_at, true)}` : `Confirmed by the buyer ${formatDate(order.confirmed_at ?? order.placed_at, true)}`}
        actions={<>
          {quoteUrl && <a href={quoteUrl} target="_blank" className="inline-flex h-10 items-center gap-1.5 rounded-lg px-3 text-sm font-medium text-zinc-600 hover:bg-zinc-100">Buyer’s view <ExternalLink className="size-3.5" /></a>}
          <OrderActions storeSlug={store.slug} orderId={id} status={order.status} next={ORDER_FLOW[order.status as OrderStatus]} invoiced={!!invoice} />
        </>}
      />

      {pending ? (
        <div className="space-y-6">
          <QuoteEditor
            storeSlug={store.slug} orderId={id} orderNo={order.order_no} version={order.version} quoteUrl={quoteUrl!} sellerNote={order.seller_note ?? ''}
            buyer={{ mobile: customer?.mobile ?? null, name: buyer.contactName || customer?.name || '' }}
            discount={{ kind: order.discount_kind ?? 'none', value: order.discount_kind === 'amount' ? paiseToInput(Number(order.discount_value)) : order.discount_kind === 'pct' ? String(Number(order.discount_value)) : '' }}
            pricing={{ mode: settings.bill.priceMode, sellerState: company!.stateCode, placeOfSupply: order.place_of_supply, charged: !!company!.gstin, roundOff: settings.bill.roundOff }}
            rows={items.map((it: any) => ({
              id: it.id, productId: it.product_id, nodeId: it.node_id, title: it.title, variant: it.variant_label, sku: it.sku, image: it.image_url, qty: it.qty,
              rate: paiseToInput(Number(it.unit_price_paise)), listPricePaise: it.list_price_paise == null ? null : Number(it.list_price_paise), discountPct: String(Number(it.discount_pct)),
              gstRate: Number(it.gst_rate), stock: it.node_id ? (it.node_stock == null ? null : Number(it.node_stock)) : (it.product_stock == null ? null : Number(it.product_stock)),
            }))}
          />
          <div className="grid gap-6 lg:grid-cols-2">{customerCard}{timeline}</div>
        </div>
      ) : (
        <div className="grid gap-6 xl:grid-cols-[1fr_360px]">
          <div className="space-y-6">
            {live && !invoice && <Notice tone="blue" title="The buyer confirmed this order">Make the bill on the right. Need to change something first? Use “Reopen for changes”.</Notice>}
            <Card>
              <CardHeader title={`${items.length} product${items.length === 1 ? '' : 's'}`} />
              <ul className="divide-y divide-zinc-100">
                {items.map((it: any) => (
                  <li key={it.id} className="flex items-start gap-4 px-5 py-3.5">
                    <span className="size-12 shrink-0 overflow-hidden rounded-lg bg-zinc-100 ring-1 ring-zinc-200">{it.image_url ? <img src={it.image_url} alt="" className="size-full object-cover" /> : <ImageOff className="m-auto mt-3.5 size-5 text-zinc-400" />}</span>
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-medium text-zinc-900">{it.title}</p>
                      <p className="text-xs text-zinc-500">{it.variant_label ? `${it.variant_label} · ` : ''}SKU {it.sku}{it.hsn ? ` · HSN ${it.hsn}` : ''} · GST {Number(it.gst_rate)}%</p>
                    </div>
                    <div className="text-right text-sm tabular-nums">
                      <p className="text-zinc-600">{it.qty} × {formatINR(Number(it.unit_price_paise))}</p>
                      {Number(it.discount_paise) > 0 && <p className="text-xs text-emerald-700">−{formatINR(Number(it.discount_paise))}{Number(it.discount_pct) > 0 ? ` (${Number(it.discount_pct)}%)` : ''}</p>}
                    </div>
                    <p className="w-28 text-right text-sm font-semibold tabular-nums">{formatINR(Number(it.total_paise))}</p>
                  </li>
                ))}
              </ul>
              <div className="space-y-1.5 border-t border-zinc-100 bg-zinc-50/50 px-5 py-4 text-sm">
                {Number(order.discount_paise) > 0 && <><Line k="Items total" v={formatINR(Number(order.items_total_paise))} /><Line k="Discount" v={`−${formatINR(Number(order.discount_paise))}`} /></>}
                <Line k="Taxable value" v={formatINR(Number(order.subtotal_paise))} />
                {Number(order.igst_paise) > 0 ? <Line k="IGST" v={formatINR(Number(order.igst_paise))} /> : <><Line k="CGST" v={formatINR(Number(order.cgst_paise))} /><Line k="SGST" v={formatINR(Number(order.sgst_paise))} /></>}
                {Number(order.round_off_paise) !== 0 && <Line k="Round off" v={formatINR(Number(order.round_off_paise))} />}
                <div className="flex justify-between border-t border-zinc-200 pt-2 text-base font-semibold"><span>Total</span><span className="tabular-nums">{formatINR(Number(order.total_paise))}</span></div>
                {live && invoice && <Line k="Received" v={formatINR(paidPaise)} />}
                {due > 0 && <div className="flex justify-between font-semibold text-rose-600"><span>Balance due</span><span className="tabular-nums">{formatINR(due)}</span></div>}
              </div>
            </Card>
            {timeline}
          </div>
          <div className="space-y-6">
            {live && (
              <InvoiceCard storeSlug={store.slug} orderId={id} invoiceNo={invoice?.invoice_no ?? null} suggested={invoice ? invoice.invoice_no : await suggestInvoiceNo(db, store.id, settings.bill.prefix)}
                billUrl={billUrl} buyerMobile={customer?.mobile ?? null} orderNo={order.order_no} totalText={formatINR(Number(order.total_paise))} />
            )}
            {customerCard}
            <Card>
              <CardHeader title="Tax" />
              <CardBody className="space-y-2 text-sm">
                <Line k="Place of supply" v={`${stateName(order.place_of_supply)} (${order.place_of_supply})`} />
                <Line k="Prices" v={order.price_mode === 'inclusive' ? 'GST included' : 'GST extra'} />
              </CardBody>
            </Card>
          </div>
        </div>
      )}
    </>
  )
}

const Line = ({ k, v }: { k: string; v: string }) => <div className="flex justify-between gap-3"><span className="text-zinc-500">{k}</span><span className="tabular-nums text-zinc-800">{v}</span></div>
