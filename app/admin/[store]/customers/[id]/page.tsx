import Link from 'next/link'
import { notFound } from 'next/navigation'
import { ArrowLeft, Mail, MapPin, Phone } from 'lucide-react'
import { pageStoreAdmin } from '@/lib/server/auth/guards'
import { getDb } from '@/lib/server/db'
import { getAddresses, getCustomer } from '@/lib/server/repos/customers'
import { customerLedger } from '@/lib/server/repos/accounts'
import { listCustomerOrders } from '@/lib/server/repos/orders'
import { formatINR } from '@/lib/shared/money'
import { formatDate } from '@/lib/shared/text'
import { stateName } from '@/lib/shared/gstin'
import { Card, CardBody, CardHeader, EmptyState, PageHeader, Stat } from '@/components/ui/Card'
import { StatusBadge } from '@/components/ui/Badge'
import { Table, Td, Th, Tr } from '@/components/ui/Table'
import { CustomerFormButton } from '@/components/admin/CustomerForm'
import { PaymentButton } from '@/components/admin/PaymentModal'
import { VoidPayment } from '../../accounts/VoidPayment'

const KIND: Record<string, string> = { invoice: 'Bill', payment: 'Payment', credit_note: 'Credit note', opening_balance: 'Opening balance', reversal: 'Payment voided' }

export default async function CustomerDetail({ params }: { params: Promise<{ store: string; id: string }> }) {
  const { store: slug, id } = await params
  const { store } = await pageStoreAdmin(slug)
  const db = await getDb()
  const c = await getCustomer(db, store.id, id)
  if (!c) notFound()
  const [addr, ledger, orders] = await Promise.all([getAddresses(db, store.id, id), customerLedger(db, store.id, id), listCustomerOrders(db, store.id, id)])
  const base = `/admin/${store.slug}`
  const billed = orders.filter((o: any) => !['cancelled', 'returned'].includes(o.status)).reduce((s: number, o: any) => s + Number(o.total_paise), 0)
  const received = ledger.payments.filter((p: any) => p.status === 'recorded').reduce((s: number, p: any) => s + Number(p.amount_paise), 0)
  const b = addr.billing
  return (
    <>
      <PageHeader back={<Link href={`${base}/customers`} className="inline-flex items-center gap-1 text-sm text-zinc-500 hover:text-zinc-900"><ArrowLeft className="size-4" /> Customers</Link>}
        title={<span className="flex items-center gap-3">{c.company_name || c.name || 'Customer'} {c.status === 'blocked' && <StatusBadge status="blocked" />}</span>}
        description={`${c.name}${c.gstin ? ` · GSTIN ${c.gstin}` : ''} · customer since ${formatDate(c.created_at)}`}
        actions={<>
          <CustomerFormButton storeSlug={store.slug} customer={{ id: c.id, name: c.name, companyName: c.company_name ?? '', gstin: c.gstin ?? '', mobile: c.mobile ?? '', email: c.email ?? '', blocked: c.status === 'blocked',
            billing: b ? { address1: b.address1, address2: b.address2 ?? '', city: b.city, stateCode: b.stateCode, pincode: b.pincode } : undefined }} />
          <PaymentButton storeSlug={store.slug} fixedCustomerId={c.id} />
        </>} />
      <div className="grid gap-4 sm:grid-cols-3">
        <Stat label="Total billed" value={formatINR(billed, { decimals: false })} sub={`${orders.length} orders`} />
        <Stat label="Received" value={formatINR(received, { decimals: false })} tone="emerald" />
        <Stat label={ledger.balancePaise < 0 ? 'Advance' : 'Balance due'} value={formatINR(Math.abs(ledger.balancePaise))} tone={ledger.balancePaise > 0 ? 'rose' : 'emerald'} sub={`${ledger.open.length} open bill${ledger.open.length === 1 ? '' : 's'}`} />
      </div>
      <div className="mt-6 grid gap-6 xl:grid-cols-[1fr_340px]">
        <Card>
          <CardHeader title="Statement" description="Every bill, payment and credit, with the running balance." />
          {ledger.entries.length === 0 ? <EmptyState title="Nothing yet" /> : (
            <Table>
              <thead><tr><Th>Date</Th><Th>Entry</Th><Th align="right">Debit</Th><Th align="right">Credit</Th><Th align="right">Balance</Th></tr></thead>
              <tbody>
                {ledger.entries.map((e: any) => (
                  <Tr key={e.id}>
                    <Td className="whitespace-nowrap text-zinc-500">{formatDate(e.entry_date)}</Td>
                    <Td>
                      <span className="font-medium text-zinc-800">{KIND[e.kind] ?? e.kind}</span>
                      {e.order_id && e.order_no ? <> · <Link href={`${base}/orders/${e.order_id}`} className="text-indigo-600 hover:underline">{e.order_no}</Link></> : null}
                      {e.note && <span className="block text-xs text-zinc-500">{e.note}</span>}
                      {e.kind === 'payment' && e.payment_state === 'void' && <span className="ml-2 text-xs text-zinc-400">(voided)</span>}
                    </Td>
                    <Td align="right">{e.amount_paise > 0 ? formatINR(e.amount_paise) : ''}</Td>
                    <Td align="right" className="text-emerald-700">{e.amount_paise < 0 ? formatINR(-e.amount_paise) : ''}</Td>
                    <Td align="right" className="font-medium">{formatINR(Math.abs(e.balance_paise))}{e.balance_paise < 0 ? ' Cr' : ''}</Td>
                  </Tr>
                ))}
              </tbody>
            </Table>
          )}
        </Card>
        <div className="space-y-6">
          <Card>
            <CardHeader title="Contact" />
            <CardBody className="space-y-3 text-sm text-zinc-700">
              {c.mobile && <p className="flex gap-2.5"><Phone className="size-4 text-zinc-400" /> {c.mobile}</p>}
              {c.email && <p className="flex gap-2.5"><Mail className="size-4 text-zinc-400" /> {c.email}</p>}
              {b && <p className="flex gap-2.5"><MapPin className="mt-0.5 size-4 shrink-0 text-zinc-400" /> <span>{[b.address1, b.address2, `${b.city} ${b.pincode}`, stateName(b.stateCode)].filter(Boolean).join(', ')}</span></p>}
            </CardBody>
          </Card>
          <Card>
            <CardHeader title="Payments" />
            {ledger.payments.length === 0 ? <EmptyState title="No payments yet" /> : (
              <ul className="divide-y divide-zinc-100">
                {ledger.payments.map((p: any) => (
                  <li key={p.id} className="flex items-center justify-between gap-3 px-5 py-3 text-sm">
                    <span><span className={p.status === 'void' ? 'text-zinc-400 line-through' : 'font-semibold tabular-nums'}>{formatINR(Number(p.amount_paise))}</span><span className="block text-xs text-zinc-500">{formatDate(p.received_on)} · {p.mode.toUpperCase()}{p.reference ? ` · ${p.reference}` : ''}</span></span>
                    {p.status === 'recorded' ? <VoidPayment storeSlug={store.slug} paymentId={p.id} /> : <StatusBadge status="void" />}
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      </div>
      <Card className="mt-6">
        <CardHeader title="Orders" />
        {orders.length === 0 ? <EmptyState title="No orders yet" /> : (
          <Table>
            <thead><tr><Th>Bill</Th><Th>Items</Th><Th>Status</Th><Th>Payment</Th><Th align="right">Total</Th></tr></thead>
            <tbody>{orders.map((o: any) => (
              <Tr key={o.id}>
                <Td><Link href={`${base}/orders/${o.id}`} className="font-medium text-zinc-900 hover:underline">{o.order_no}</Link><span className="block text-xs text-zinc-500">{formatDate(o.placed_at)}</span></Td>
                <Td className="max-w-xs truncate text-zinc-600">{o.titles}</Td>
                <Td><StatusBadge status={o.status} /></Td>
                <Td>{['cancelled', 'returned'].includes(o.status) ? '—' : <StatusBadge status={o.payment_status} />}</Td>
                <Td align="right" className="font-medium">{formatINR(Number(o.total_paise))}</Td>
              </Tr>
            ))}</tbody>
          </Table>
        )}
      </Card>
    </>
  )
}
