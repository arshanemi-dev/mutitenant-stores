import { Boxes, LayoutDashboard, MessageSquare, Store, Users } from 'lucide-react'
import { pageMaster } from '@/lib/server/auth/guards'
import { isDev } from '@/lib/server/env'
import { Shell } from '@/components/panel/Shell'

export default async function MasterLayout({ children }: { children: React.ReactNode }) {
  const user = await pageMaster()
  const nav = [
    { items: [{ href: '/master', label: 'Dashboard', icon: <LayoutDashboard />, exact: true }] },
    { label: 'Platform', items: [
      { href: '/master/admins', label: 'Admins', icon: <Users /> },
      { href: '/master/stores', label: 'Stores', icon: <Store /> },
      { href: '/master/plans', label: 'Plans', icon: <Boxes /> },
    ] },
    ...(isDev ? [{ label: 'Developer', items: [{ href: '/dev/outbox', label: 'Dev inbox', icon: <MessageSquare /> }] }] : []),
  ]
  return <Shell nav={nav} user={user}>{children}</Shell>
}
