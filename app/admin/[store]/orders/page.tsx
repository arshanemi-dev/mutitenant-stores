import Link from 'next/link'
import { ShoppingBag } from 'lucide-react'
import { pageStoreAdmin } from '@/lib/server/auth/guards'
import { getDb } from '@/lib/server/db'
import { listOrders, orderCounts } from '@/lib/server/repos/orders'
import { formatINR } from '@/lib/shared/money'
import { formatDate, maskMobile } from '@/lib/shared/text'
import { Card, EmptyState, PageHeader } from '@/components/ui/Card'
import { StatusBadge } from '@/components/ui/Badge'
import { Pagination, Table, Td, Th, Tr } from '@/components/ui/Table'
import { FilterTabs, SearchBox } from '@/components/ui/SearchBox'

export const metadata = { title: 'Orders' }

export default async function OrdersPage({ params, searchParams }: { params: Promise<{ store: string }>; searchParams: Promise<{ q?: string; status?: string; payment?: string; page?: string }> }) {
  const { store: slug } = await params
  const sp = await searchParams
  const { store } = await pageStoreAdmin(slug)
  const db = await getDb()
  const [list, counts] = await Promise.all([listOrders(db, store.id, { search: sp.q, status: sp.status, payment: sp.payment, page: Number(sp.page) || 1 }), orderCounts(db, store.id)])
  const base = `/admin/${store.slug}`
  return (
    <>
      <PageHeader title="Orders" description="A buyer shares a cart → an open order. You set prices, the buyer confirms, you make the bill." />
      <Card>
        <div className="flex flex-col gap-3 border-b border-zinc-100 px-5 py-3 lg:flex-row lg:items-center lg:justify-between">
          <FilterTabs options={[{ value: '', label: 'All' }, { value: 'pending', label: 'Open orders', count: counts.pending }, { value: 'to_bill', label: 'To bill', count: counts.to_bill }, { value: 'open', label: 'To ship', count: counts.to_ship }, { value: 'delivered', label: 'Delivered' }, { value: 'cancelled', label: 'Cancelled' }]} />
          <div className="flex flex-col gap-2 sm:flex-row">
            <FilterTabs param="payment" options={[{ value: '', label: 'Any payment' }, { value: 'unpaid', label: 'Unpaid' }, { value: 'partly_paid', label: 'Part paid' }, { value: 'paid', label: 'Paid' }]} />
            <SearchBox placeholder="Bill no., company or mobile" />
          </div>
        </div>
        {list.rows.length === 0 ? (
          <EmptyState icon={<ShoppingBag className="size-5" />} title={sp.q || sp.status || sp.payment ? 'No orders match' : 'No orders yet'} description={sp.q ? 'Try another search.' : 'Orders from your store show up here.'} />
        ) : (
          <>
            <Table>
              <thead><tr><Th>Order</Th><Th>Customer</Th><Th>Items</Th><Th>Status</Th><Th>Bill</Th><Th>Payment</Th><Th align="right">Total</Th></tr></thead>
              <tbody>
                {list.rows.map((o: any) => (
                  <Tr key={o.id}>
                    <Td><Link href={`${base}/orders/${o.id}`} className="font-medium text-zinc-900 hover:underline">{o.order_no}</Link><span className="block text-xs text-zinc-500">{formatDate(o.placed_at, true)}</span></Td>
                    <Td><span className="block font-medium text-zinc-800">{o.company}</span><span className="text-xs text-zinc-500">{o.customer_name || '—'} · {maskMobile(o.mobile)}</span></Td>
                    <Td>{o.items}</Td>
                    <Td><StatusBadge status={o.status} /></Td>
                    <Td>{o.invoice_no ? <span className="font-mono text-xs text-zinc-700">{o.invoice_no}</span> : o.status === 'pending' || ['cancelled', 'returned'].includes(o.status) ? <span className="text-zinc-400">—</span> : <span className="text-xs font-medium text-indigo-600">To bill</span>}</Td>
                    <Td>{!o.invoice_no || ['cancelled', 'returned'].includes(o.status) ? <span className="text-zinc-400">—</span> : <StatusBadge status={o.payment_status} />}</Td>
                    <Td align="right"><span className="font-semibold text-zinc-900">{formatINR(Number(o.total_paise))}</span>{Number(o.paid_paise) > 0 && o.payment_status !== 'paid' && <span className="block text-xs text-zinc-500">{formatINR(Number(o.total_paise) - Number(o.paid_paise))} due</span>}</Td>
                  </Tr>
                ))}
              </tbody>
            </Table>
            <Pagination page={list.page} pageSize={list.pageSize} total={list.total} basePath={`${base}/orders`} params={{ q: sp.q, status: sp.status, payment: sp.payment }} />
          </>
        )}
      </Card>
    </>
  )
}
