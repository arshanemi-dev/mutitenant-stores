import Link from 'next/link'
import { AlarmClock, HandCoins, PiggyBank, Wallet } from 'lucide-react'
import { pageStoreAdmin } from '@/lib/server/auth/guards'
import { getDb } from '@/lib/server/db'
import { receivables } from '@/lib/server/repos/accounts'
import { listCustomers } from '@/lib/server/repos/customers'
import { formatINR } from '@/lib/shared/money'
import { formatDate } from '@/lib/shared/text'
import { Card, CardBody, CardHeader, EmptyState, PageHeader, Stat } from '@/components/ui/Card'
import { StatusBadge } from '@/components/ui/Badge'
import { Table, Td, Th, Tr } from '@/components/ui/Table'
import { PaymentButton } from '@/components/admin/PaymentModal'
import { VoidPayment } from './VoidPayment'

export const metadata = { title: 'Accounts & dues' }

export default async function AccountsPage({ params }: { params: Promise<{ store: string }> }) {
  const { store: slug } = await params
  const { store } = await pageStoreAdmin(slug)
  const db = await getDb()
  const [r, dues, all] = await Promise.all([
    receivables(db, store.id),
    listCustomers(db, store.id, { dues: true, pageSize: 100 }),
    listCustomers(db, store.id, { pageSize: 100 }),
  ])
  const base = `/admin/${store.slug}`
  const buckets = Object.entries(r.buckets) as Array<[string, number]>
  const maxBucket = Math.max(...buckets.map(([, v]) => v), 1)
  const customers = all.rows.map((c: any) => ({ id: c.id, label: `${c.company_name || c.name || 'Customer'}${c.mobile ? ` · ${c.mobile.slice(-4)}` : ''}`, balancePaise: Number(c.balance_paise) }))
  return (
    <>
      <PageHeader title="Accounts & dues" description="Who has paid, who hasn’t, and how much money is still to come." actions={<PaymentButton storeSlug={store.slug} customers={customers} />} />
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Stat label="Still to collect" value={formatINR(r.receivablePaise, { decimals: false })} sub={`${dues.total} customer${dues.total === 1 ? '' : 's'} owe money`} icon={<Wallet className="size-5" />} tone="rose" />
        <Stat label="Overdue (30+ days)" value={formatINR(r.overduePaise, { decimals: false })} icon={<AlarmClock className="size-5" />} tone="amber" />
        <Stat label="Collected this month" value={formatINR(r.collectedMonthPaise, { decimals: false })} icon={<HandCoins className="size-5" />} tone="emerald" />
        <Stat label="Advances held" value={formatINR(r.advancePaise, { decimals: false })} sub="Paid before billing" icon={<PiggyBank className="size-5" />} tone="sky" />
      </div>
      <div className="mt-6 grid gap-6 xl:grid-cols-[1fr_360px]">
        <Card>
          <CardHeader title="Customers with dues" description="Biggest balance first." />
          {dues.rows.length === 0 ? <EmptyState title="Nobody owes you money" description="Every bill is paid. Nice work." /> : (
            <Table>
              <thead><tr><Th>Customer</Th><Th align="center">Orders</Th><Th align="right">Billed</Th><Th align="right">Due</Th><Th /></tr></thead>
              <tbody>
                {dues.rows.map((c: any) => (
                  <Tr key={c.id}>
                    <Td><Link href={`${base}/customers/${c.id}`} className="font-medium text-zinc-900 hover:underline">{c.company_name || c.name}</Link><span className="block text-xs text-zinc-500">{c.name}{c.mobile ? ` · ${c.mobile}` : ''}</span></Td>
                    <Td align="center">{c.orders}</Td>
                    <Td align="right">{formatINR(Number(c.billed_paise), { decimals: false })}</Td>
                    <Td align="right" className="font-semibold text-rose-600">{formatINR(Number(c.balance_paise))}</Td>
                    <Td align="right"><PaymentButton storeSlug={store.slug} fixedCustomerId={c.id} size="sm" variant="outline" /></Td>
                  </Tr>
                ))}
              </tbody>
            </Table>
          )}
        </Card>
        <div className="space-y-6">
          <Card>
            <CardHeader title="Age of unpaid bills" description="Days since the bill date" />
            <CardBody className="space-y-3">
              {buckets.map(([k, v]) => (
                <div key={k}>
                  <div className="mb-1 flex justify-between text-[13px]"><span className="font-medium text-zinc-700">{k} days</span><span className="tabular-nums text-zinc-600">{formatINR(v, { decimals: false })}</span></div>
                  <div className="h-2 rounded-full bg-zinc-100"><div className={`h-2 rounded-full ${k === '0-30' ? 'bg-indigo-500' : k === '31-60' ? 'bg-amber-500' : 'bg-rose-500'}`} style={{ width: `${v ? Math.max(3, (v / maxBucket) * 100) : 0}%` }} /></div>
                </div>
              ))}
            </CardBody>
          </Card>
          <Card>
            <CardHeader title="Recent payments" />
            {r.recent.length === 0 ? <EmptyState title="No payments yet" /> : (
              <ul className="divide-y divide-zinc-100">
                {r.recent.map((p: any) => (
                  <li key={p.id} className="flex items-center justify-between gap-3 px-5 py-3 text-sm">
                    <span className="min-w-0"><Link href={`${base}/customers/${p.customer_id}`} className="block truncate font-medium text-zinc-900 hover:underline">{p.company_name || p.name}</Link><span className="text-xs text-zinc-500">{formatDate(p.received_on)} · {p.mode.toUpperCase()}</span></span>
                    <span className="flex items-center gap-3"><span className={p.status === 'void' ? 'text-zinc-400 line-through tabular-nums' : 'font-semibold tabular-nums text-emerald-700'}>{formatINR(Number(p.amount_paise))}</span>{p.status === 'recorded' ? <VoidPayment storeSlug={store.slug} paymentId={p.id} /> : <StatusBadge status="void" />}</span>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      </div>
    </>
  )
}
