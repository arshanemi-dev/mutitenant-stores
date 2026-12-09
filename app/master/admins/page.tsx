import Link from 'next/link'
import { UserPlus, Users } from 'lucide-react'
import { getDb } from '@/lib/server/db'
import { listAdmins } from '@/lib/server/repos/users'
import { formatDate, initials, maskMobile } from '@/lib/shared/text'
import { stateName } from '@/lib/shared/gstin'
import { Button } from '@/components/ui/Button'
import { Card, EmptyState, PageHeader } from '@/components/ui/Card'
import { StatusBadge, Badge } from '@/components/ui/Badge'
import { Table, Td, Th, Tr } from '@/components/ui/Table'

export const metadata = { title: 'Admins' }

export default async function AdminsPage() {
  const admins = await listAdmins(await getDb())
  return (
    <>
      <PageHeader title="Admins" description="Store owners. Only you can create admins and their companies." actions={<Button href="/master/admins/new" icon={<UserPlus className="size-4" />}>New admin</Button>} />
      <Card>
        {admins.length === 0 ? (
          <EmptyState icon={<Users className="size-5" />} title="No admins yet" description="Create the first admin. They get an invite on WhatsApp and email." action={<Button href="/master/admins/new">New admin</Button>} />
        ) : (
          <Table>
            <thead><tr><Th>Admin</Th><Th>Company</Th><Th>GSTIN</Th><Th align="center">Stores</Th><Th>Status</Th><Th>Last login</Th></tr></thead>
            <tbody>
              {admins.map((a: any) => (
                <Tr key={a.id}>
                  <Td>
                    <Link href={`/master/admins/${a.id}`} className="flex items-center gap-3">
                      <span className="grid size-9 shrink-0 place-items-center rounded-full bg-indigo-50 text-xs font-semibold text-indigo-700">{initials(a.name)}</span>
                      <span className="min-w-0">
                        <span className="block truncate font-medium text-zinc-900 hover:underline">{a.name}</span>
                        <span className="block truncate text-xs text-zinc-500">{a.email} · {maskMobile(a.mobile)}</span>
                      </span>
                    </Link>
                  </Td>
                  <Td><span className="block font-medium text-zinc-800">{a.company_name}</span><span className="text-xs text-zinc-500">{a.city}, {stateName(a.state_code)}</span></Td>
                  <Td>{a.gstin ? <span className="font-mono text-xs">{a.gstin}</span> : <span className="text-zinc-400">—</span>}</Td>
                  <Td align="center">{a.stores}{a.stores_attention > 0 && <Badge tone="amber" className="ml-2">{a.stores_attention} attention</Badge>}</Td>
                  <Td><StatusBadge status={a.status} /></Td>
                  <Td className="text-zinc-500">{a.last_login_at ? formatDate(a.last_login_at, true) : 'Never'}</Td>
                </Tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>
    </>
  )
}
