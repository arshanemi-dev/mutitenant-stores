import Link from 'next/link'
import { notFound, redirect } from 'next/navigation'
import { ChevronRight, Download, Package } from 'lucide-react'
import { getDb } from '@/lib/server/db'
import { getStorefront } from '@/lib/server/repos/stores'
import { currentCustomer } from '@/lib/server/storefront'
import { listCustomerOrders } from '@/lib/server/repos/orders'
import { formatINR } from '@/lib/shared/money'
import { formatDate } from '@/lib/shared/text'
import { StoreStatus } from '@/components/store/StoreStatus'
import { LogoutButton } from './LogoutButton'

export const metadata = { title: 'My orders' }

export default async function MyOrders({ params }: { params: Promise<{ site: string }> }) {
  const sf = await getStorefront(decodeURIComponent((await params).site))
  if (!sf) notFound()
  const c = await currentCustomer(sf.store.id)
  if (!c) redirect('/login?next=/orders')
  const orders = await listCustomerOrders(await getDb(), sf.store.id, c.id)
  return (
    <div className="mx-auto max-w-4xl px-4 py-8 sm:px-6 sm:py-10">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div><h1 className="text-2xl font-bold tracking-tight sm:text-3xl">My orders</h1><p className="mt-1 text-sm text-st-muted">{c.company_name || c.name || c.mobile} · {c.mobile ?? c.email}</p></div>
        <LogoutButton />
      </div>
      {orders.length === 0 ? (
        <div className="mt-10 flex flex-col items-center rounded-st-lg border border-dashed border-st-border py-16 text-center">
          <Package className="size-10 text-st-muted" />
          <p className="mt-4 font-semibold">No orders yet</p>
          <Link href="/" className="mt-4 rounded-st bg-st-primary px-5 py-2.5 text-sm font-semibold text-st-on-primary">Start shopping</Link>
        </div>
      ) : (
        <ul className="mt-6 space-y-3">
          {orders.map((o: any) => (
            <li key={o.id} className="flex items-center gap-4 rounded-st-lg border border-st-border bg-st-card p-4 transition hover:border-st-primary/50">
              <Link href={`/orders/${o.id}`} className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2"><span className="font-semibold">{o.order_no}</span><StoreStatus status={o.status} />{o.invoice_no && !['cancelled', 'returned'].includes(o.status) && o.payment_status !== 'paid' && <StoreStatus status={o.payment_status} />}</div>
                {o.status === 'pending' && <p className="mt-1 text-xs font-medium text-amber-700">Open — add more, share, or confirm it</p>}
                <p className="mt-1 truncate text-sm text-st-muted">{o.titles}{o.items > 3 ? ` +${o.items - 3} more` : ''}</p>
                <p className="mt-1 text-xs text-st-muted">{formatDate(o.placed_at, true)}</p>
              </Link>
              <div className="flex flex-col items-end gap-2">
                <span className="font-bold tabular-nums">{formatINR(Number(o.total_paise))}</span>
                {o.invoice_no && <a href={`/api/store/orders/${o.id}/bill?download=1`} className="inline-flex items-center gap-1 text-xs font-medium text-st-primary hover:underline"><Download className="size-3.5" /> Bill</a>}
              </div>
              <ChevronRight className="hidden size-5 text-st-muted sm:block" />
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
