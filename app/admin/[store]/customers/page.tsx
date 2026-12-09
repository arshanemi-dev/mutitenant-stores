import Link from 'next/link'
import { Users } from 'lucide-react'
import { pageStoreAdmin } from '@/lib/server/auth/guards'
import { getDb } from '@/lib/server/db'
import { listCustomers } from '@/lib/server/repos/customers'
import { formatINR } from '@/lib/shared/money'
import { formatDate, initials, maskMobile } from '@/lib/shared/text'
import { Card, EmptyState, PageHeader } from '@/components/ui/Card'
import { Badge, StatusBadge } from '@/components/ui/Badge'
import { Pagination, Table, Td, Th, Tr } from '@/components/ui/Table'
import { FilterTabs, SearchBox } from '@/components/ui/SearchBox'
import { CustomerFormButton } from '@/components/admin/CustomerForm'

export const metadata = { title: 'Customers' }

export default async function CustomersPage({ params, searchParams }: { params: Promise<{ store: string }>; searchParams: Promise<{ q?: string; page?: string; status?: string }> }) {
  const { store: slug } = await params
  const sp = await searchParams
  const { store } = await pageStoreAdmin(slug)
  const list = await listCustomers(await getDb(), store.id, { search: sp.q, page: Number(sp.page) || 1, dues: sp.status === 'dues' })
  const base = `/admin/${store.slug}`
  return (
    <>
      <PageHeader title="Customers" description="People who ordered from your store, and customers you added." actions={<CustomerFormButton storeSlug={store.slug} />} />
      <Card>
        <div className="flex flex-col gap-3 border-b border-zinc-100 px-5 py-3 sm:flex-row sm:items-center sm:justify-between">
          <FilterTabs options={[{ value: '', label: 'All' }, { value: 'dues', label: 'With dues' }]} />
          <SearchBox placeholder="Name, company, mobile or email" />
        </div>
        {list.rows.length === 0 ? (
          <EmptyState icon={<Users className="size-5" />} title={sp.q || sp.status ? 'No customers match' : 'No customers yet'} description="Customers are added when they order, or you can add them yourself." />
        ) : (
          <>
            <Table>
              <thead><tr><Th>Customer</Th><Th>Contact</Th><Th align="center">Orders</Th><Th align="right">Billed</Th><Th align="right">Balance</Th><Th>Last order</Th></tr></thead>
              <tbody>
                {list.rows.map((c: any) => {
                  const bal = Number(c.balance_paise)
                  return (
                    <Tr key={c.id}>
                      <Td>
                        <Link href={`${base}/customers/${c.id}`} className="flex items-center gap-3">
                          <span className="grid size-9 shrink-0 place-items-center rounded-full bg-zinc-100 text-xs font-semibold text-zinc-600">{initials(c.company_name || c.name || '?')}</span>
                          <span className="min-w-0"><span className="block truncate font-medium text-zinc-900 hover:underline">{c.company_name || c.name || 'New customer'}</span><span className="block truncate text-xs text-zinc-500">{c.company_name ? c.name : ''}{c.gstin ? ` · ${c.gstin}` : ''}</span></span>
                          {c.status === 'blocked' && <StatusBadge status="blocked" />}
                        </Link>
                      </Td>
                      <Td className="text-zinc-600">{maskMobile(c.mobile) || c.email}</Td>
                      <Td align="center">{c.orders}</Td>
                      <Td align="right">{formatINR(Number(c.billed_paise), { decimals: false })}</Td>
                      <Td align="right">{bal > 0 ? <span className="font-semibold text-rose-600">{formatINR(bal)}</span> : bal < 0 ? <Badge tone="green">{formatINR(-bal)} advance</Badge> : <span className="text-zinc-400">Settled</span>}</Td>
                      <Td className="text-zinc-500">{c.last_order_at ? formatDate(c.last_order_at) : '—'}</Td>
                    </Tr>
                  )
                })}
              </tbody>
            </Table>
            <Pagination page={list.page} pageSize={list.pageSize} total={list.total} basePath={`${base}/customers`} params={{ q: sp.q, status: sp.status }} />
          </>
        )}
      </Card>
    </>
  )
}
