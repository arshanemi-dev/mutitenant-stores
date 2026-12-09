import type { Metadata } from 'next'
import { redirect } from 'next/navigation'
import { getPanelUser } from '@/lib/server/auth/guards'
import { isDev } from '@/lib/server/env'
import { AuthShell } from '@/components/panel/AuthShell'
import { LoginForm } from './LoginForm'

export const metadata: Metadata = { title: 'Log in' }

export default async function LoginPage() {
  const user = await getPanelUser()
  if (user) redirect(user.role === 'master_admin' ? '/master' : '/admin')
  return (
    <AuthShell>
      <LoginForm dev={isDev} />
    </AuthShell>
  )
}
