import Link from 'next/link'
import { AlertTriangle, ArrowRight, IndianRupee, PackageCheck, ShoppingBag, TrendingUp, Wallet } from 'lucide-react'
import { pageStoreAdmin } from '@/lib/server/auth/guards'
import { getDb } from '@/lib/server/db'
import { dashboardStats } from '@/lib/server/repos/orders'
import { formatINR } from '@/lib/shared/money'
import { formatDate } from '@/lib/shared/text'
import { Card, CardHeader, EmptyState, PageHeader, Stat } from '@/components/ui/Card'
import { StatusBadge } from '@/components/ui/Badge'
import { Button } from '@/components/ui/Button'
import { SalesBars } from '@/components/charts/SalesBars'

export const metadata = { title: 'Dashboard' }

export default async function Dashboard({ params }: { params: Promise<{ store: string }> }) {
  const { store: slug } = await params
  const { user, store } = await pageStoreAdmin(slug)
  const { kpi, series, top, lowStock, recent } = await dashboardStats(await getDb(), store.id)
  const base = `/admin/${store.slug}`
  const monthTotal = series.reduce((s, d) => s + d.paise, 0)
  const hour = Number(new Date().toLocaleString('en-IN', { hour: 'numeric', hour12: false, timeZone: 'Asia/Kolkata' }))
  return (
    <>
      <PageHeader title={`Good ${hour < 12 ? 'morning' : hour < 17 ? 'afternoon' : 'evening'}, ${user.name.split(' ')[0]}`} description={`Here’s how ${store.name} is doing.`}
        actions={<><Button variant="outline" href={`${base}/accounts`} icon={<Wallet className="size-4" />}>Record payment</Button><Button href={`${base}/products/new`}>Add product</Button></>} />
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Stat label="Sales today" value={formatINR(Number(kpi.today_paise), { decimals: false })} sub={`${kpi.today_orders} order${kpi.today_orders === 1 ? '' : 's'}`} icon={<TrendingUp className="size-5" />} />
        <Stat label="This month" value={formatINR(Number(kpi.month_paise), { decimals: false })} sub={`${kpi.month_orders} orders · all time ${formatINR(Number(kpi.all_paise), { decimals: false })}`} icon={<IndianRupee className="size-5" />} tone="emerald" />
        <Stat label="Money to collect" value={formatINR(Math.max(0, Number(kpi.receivable_paise)), { decimals: false })} sub={`${formatINR(Number(kpi.collected_month_paise), { decimals: false })} collected this month`} icon={<Wallet className="size-5" />} tone="amber" href={`${base}/accounts`} />
        <Stat label="Waiting for you" value={kpi.pending + kpi.to_bill} sub={`${kpi.pending} open order${kpi.pending === 1 ? '' : 's'} · ${kpi.to_bill} to bill · ${kpi.to_ship} to ship`} icon={<PackageCheck className="size-5" />} tone="sky"
          href={`${base}/orders?status=${kpi.pending ? 'pending' : kpi.to_bill ? 'to_bill' : 'open'}`} />
      </div>
      <div className="mt-6 grid gap-6 xl:grid-cols-3">
        <Card className="xl:col-span-2">
          <CardHeader title="Daily sales" description={`Last 30 days · ${formatINR(monthTotal, { decimals: false })} in total`} />
          <div className="px-3 pb-4 pt-2 sm:px-5">{monthTotal > 0 ? <SalesBars data={series} /> : <EmptyState title="No sales in the last 30 days" description="Share your store link with customers to get the first order." />}</div>
        </Card>
        <Card>
          <CardHeader title="Top products" description="Last 30 days" />
          {top.length === 0 ? <EmptyState title="No sales yet" /> : (
            <ol className="divide-y divide-zinc-100">
              {top.map((t: any, i: number) => (
                <li key={t.product_id} className="flex items-center gap-3 px-5 py-3">
                  <span className="grid size-6 place-items-center rounded-md bg-zinc-100 text-xs font-semibold text-zinc-600">{i + 1}</span>
                  <Link href={`${base}/products/${t.product_id}`} className="min-w-0 flex-1 truncate text-sm font-medium text-zinc-800 hover:underline">{t.title}</Link>
                  <span className="text-right text-sm"><span className="block font-semibold tabular-nums">{formatINR(Number(t.paise), { decimals: false })}</span><span className="text-xs text-zinc-500">{t.qty} pcs</span></span>
                </li>
              ))}
            </ol>
          )}
        </Card>
      </div>
      <div className="mt-6 grid gap-6 xl:grid-cols-3">
        <Card className="xl:col-span-2">
          <CardHeader title="Recent orders" action={<Link href={`${base}/orders`} className="inline-flex items-center gap-1 text-sm font-medium text-indigo-600 hover:text-indigo-500">All orders <ArrowRight className="size-4" /></Link>} />
          {recent.length === 0 ? <EmptyState icon={<ShoppingBag className="size-5" />} title="No orders yet" /> : (
            <ul className="divide-y divide-zinc-100">
              {recent.map((o: any) => (
                <li key={o.id}>
                  <Link href={`${base}/orders/${o.id}`} className="flex items-center gap-4 px-5 py-3 hover:bg-zinc-50">
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium text-zinc-900">{o.company}</p>
                      <p className="text-xs text-zinc-500">{o.order_no} · {formatDate(o.placed_at, true)}</p>
                    </div>
                    <div className="hidden gap-1.5 sm:flex"><StatusBadge status={o.status} /><StatusBadge status={o.payment_status} /></div>
                    <span className="w-24 text-right text-sm font-semibold tabular-nums">{formatINR(Number(o.total_paise))}</span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Card>
        <Card>
          <CardHeader title="Low stock" description="At or below the alert level" />
          {lowStock.length === 0 ? <EmptyState title="Stock looks good" /> : (
            <ul className="divide-y divide-zinc-100">
              {lowStock.map((n: any) => (
                <li key={n.id}>
                  <Link href={`${base}/products/${n.product_id}`} className="flex items-center gap-3 px-5 py-3 hover:bg-zinc-50">
                    <AlertTriangle className={`size-4 shrink-0 ${n.stock <= 0 ? 'text-rose-500' : 'text-amber-500'}`} />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium text-zinc-800">{n.title}</p>
                      <p className="truncate text-xs text-zinc-500">{n.label} · {n.sku}</p>
                    </div>
                    <span className={`text-sm font-semibold tabular-nums ${n.stock <= 0 ? 'text-rose-600' : 'text-amber-700'}`}>{n.stock}</span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </>
  )
}
