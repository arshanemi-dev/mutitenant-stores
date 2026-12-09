import { redirect } from 'next/navigation'
import { getPanelUser } from '@/lib/server/auth/guards'

export default async function Home() {
  const user = await getPanelUser()
  redirect(!user ? '/login' : user.role === 'master_admin' ? '/master' : '/admin')
}
