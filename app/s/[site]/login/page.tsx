import { redirect } from 'next/navigation'
import { getStorefront } from '@/lib/server/repos/stores'
import { currentCustomer } from '@/lib/server/storefront'
import { LoginPanel } from './LoginPanel'

export const metadata = { title: 'Log in' }

export default async function Login({ params, searchParams }: { params: Promise<{ site: string }>; searchParams: Promise<{ next?: string }> }) {
  const sf = await getStorefront(decodeURIComponent((await params).site))
  const { next } = await searchParams
  const safe = next && /^\/(?!\/)[\w\-/?=&%.]*$/.test(next) ? next : '/orders'
  if (sf && (await currentCustomer(sf.store.id))) redirect(safe)
  return (
    <div className="mx-auto max-w-md px-4 py-12 sm:py-20">
      <h1 className="text-2xl font-bold tracking-tight">Log in to {sf?.settings.profile.displayName || sf?.store.name}</h1>
      <p className="mt-2 text-st-muted">See your orders and download your bills.</p>
      <div className="mt-8 rounded-st-lg border border-st-border bg-st-card p-6 shadow-sm"><LoginPanel next={safe} /></div>
    </div>
  )
}
