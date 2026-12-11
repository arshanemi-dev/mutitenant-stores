import { BarChart3, Boxes, ExternalLink, LayoutDashboard, Package, Receipt, Settings, ShoppingBag, Sparkles, Users, Wallet } from 'lucide-react'
import { pageStoreAdmin } from '@/lib/server/auth/guards'
import { getDb } from '@/lib/server/db'
import { isDev, storeUrl } from '@/lib/server/env'
import { getStoreSettings, listStoresForAdmin } from '@/lib/server/repos/stores'
import { planUsage } from '@/lib/server/repos/subscriptions'
import { orderCounts, storePrimaryHost } from '@/lib/server/repos/orders'
import { inventorySummary } from '@/lib/server/repos/inventory'
import { formatDate } from '@/lib/shared/text'
import { Shell } from '@/components/panel/Shell'
import { StoreSwitcher } from '@/components/panel/StoreSwitcher'
import { Button } from '@/components/ui/Button'

export default async function StoreAdminLayout({ children, params }: { children: React.ReactNode; params: Promise<{ store: string }> }) {
  const { store: slug } = await params
  const { user, store } = await pageStoreAdmin(slug)
  const db = await getDb()
  const [stores, usage, settings, host, counts, stock] = await Promise.all([
    listStoresForAdmin(user.id), planUsage(db, store.id), getStoreSettings(db, store), storePrimaryHost(db, store), orderCounts(db, store.id), inventorySummary(db, store.id),
  ])
  const open = counts.pending + counts.to_bill
  const base = `/admin/${store.slug}`
  const nav = [
    { items: [{ href: base, label: 'Dashboard', icon: <LayoutDashboard />, exact: true }] },
    { label: 'Sales', items: [
      { href: `${base}/orders`, label: 'Orders', icon: <ShoppingBag />, badge: open || undefined },
      { href: `${base}/customers`, label: 'Customers', icon: <Users /> },
      { href: `${base}/accounts`, label: 'Accounts & dues', icon: <Wallet /> },
    ] },
    { label: 'Catalog', items: [
      { href: `${base}/products`, label: 'Products', icon: <Package />, badge: `${usage.used}/${usage.limit}` },
      { href: `${base}/inventory`, label: 'Inventory', icon: <Boxes />, badge: stock.outOfStock + stock.low || undefined },
    ] },
    { label: 'Store', items: [
      { href: `${base}/settings`, label: 'Settings', icon: <Settings /> },
      { href: `${base}/plan`, label: 'My plan', icon: <Sparkles /> },
      ...(isDev ? [{ href: '/dev/outbox', label: 'Dev inbox', icon: <Receipt /> }] : []),
    ] },
  ]
  const sub = usage.sub
  let banner: React.ReactNode = null
  if (store.status === 'grace') banner = <Banner tone="amber" text={`Your plan ended. The store pauses on ${sub?.grace_ends_at ? formatDate(sub.grace_ends_at) : 'soon'} unless renewed. New products are blocked.`} href={`${base}/plan`} />
  else if (store.status === 'paused') banner = <Banner tone="red" text="Your store is paused, so customers can’t order. Renew your plan to open it again — all your data is safe." href={`${base}/plan`} />
  else if (store.status === 'suspended') banner = <Banner tone="red" text="Your store is suspended by the platform. Please contact support." />
  else if (store.status === 'draft') banner = <Banner tone="blue" text="Your store is not live yet. It opens when your plan starts." href={`${base}/plan`} />
  else if (usage.daysLeft !== null && usage.daysLeft <= 7) banner = <Banner tone="amber" text={`Your plan ends in ${usage.daysLeft} day${usage.daysLeft === 1 ? '' : 's'}. Renew to keep the store live.`} href={`${base}/plan`} />
  return (
    <Shell
      nav={nav} user={user} banner={banner}
      switcher={<StoreSwitcher current={store.slug} stores={stores.map((s) => ({ slug: s.slug, name: s.name }))} logo={settings.profile.logoUrl} />}
      footerLink={<a href={storeUrl(host)} target="_blank" className="flex h-9 items-center justify-between rounded-lg px-3 text-sm font-medium text-zinc-600 hover:bg-zinc-100"><span className="inline-flex items-center gap-2"><BarChart3 className="size-4 text-zinc-400" /> View your store</span><ExternalLink className="size-3.5 text-zinc-400" /></a>}
    >
      {children}
    </Shell>
  )
}

function Banner({ tone, text, href }: { tone: 'amber' | 'red' | 'blue'; text: string; href?: string }) {
  const t = { amber: 'bg-amber-50 text-amber-900 border-amber-200', red: 'bg-rose-50 text-rose-900 border-rose-200', blue: 'bg-sky-50 text-sky-900 border-sky-200' }
  return (
    <div className={`flex flex-wrap items-center justify-between gap-3 border-b px-4 py-2.5 text-sm sm:px-6 lg:px-8 ${t[tone]}`} role="status">
      <span>{text}</span>
      {href && <Button size="xs" variant="outline" href={href}>See plan</Button>}
    </div>
  )
}
