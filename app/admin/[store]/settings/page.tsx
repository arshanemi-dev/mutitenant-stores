import Link from 'next/link'
import { pageStoreAdmin } from '@/lib/server/auth/guards'
import { getDb } from '@/lib/server/db'
import { getCompany, getStoreSettings } from '@/lib/server/repos/stores'
import { listManagers } from '@/lib/server/repos/settings'
import { financialYear, formatBillNo } from '@/lib/shared/billNumber'
import { cn } from '@/lib/shared/cn'
import { Card, CardHeader, PageHeader } from '@/components/ui/Card'
import { StoreInfoForm } from './StoreInfoForm'
import { ThemeEditor } from './ThemeEditor'
import { BillSettingsForm } from './BillSettingsForm'
import { ManagersPanel } from './ManagersPanel'
import { Domains } from '@/app/master/stores/[id]/Domains'
import { listDomains, vercelConfigured } from '@/lib/server/domains'
import { env } from '@/lib/server/env'

export const metadata = { title: 'Settings' }

const TABS = [
  { key: 'store', label: 'Store details' }, { key: 'look', label: 'Theme & fonts' }, { key: 'bill', label: 'Bills' }, { key: 'domains', label: 'Domains' }, { key: 'managers', label: 'Seller managers' },
] as const

export default async function SettingsPage({ params, searchParams }: { params: Promise<{ store: string }>; searchParams: Promise<{ tab?: string }> }) {
  const { store: slug } = await params
  const { tab = 'store' } = await searchParams
  const { user, store } = await pageStoreAdmin(slug)
  const db = await getDb()
  const [settings, company, managers, [me], [counter]] = await Promise.all([
    getStoreSettings(db, store), getCompany(db, store.admin_id), listManagers(db, store.id),
    db.query<{ mobile: string | null; mobile_verified_at: Date | null }>('select mobile, mobile_verified_at from platform_users where id = $1', [user.id]),
    db.query<{ last_seq: number }>('select last_seq from invoice_counters where store_id = $1 and fy = $2', [store.id, financialYear(new Date())]),
  ])
  const base = `/admin/${store.slug}/settings`
  return (
    <>
      <PageHeader title="Settings" description="How your store looks, what your bills say, and who gets them on WhatsApp." />
      <nav className="mb-6 flex gap-1 overflow-x-auto border-b border-zinc-200 no-scrollbar" aria-label="Settings sections">
        {TABS.map((t) => (
          <Link key={t.key} href={`${base}?tab=${t.key}`} aria-current={tab === t.key ? 'page' : undefined}
            className={cn('-mb-px whitespace-nowrap border-b-2 px-3 py-2.5 text-sm font-medium transition', tab === t.key ? 'border-indigo-600 text-indigo-700' : 'border-transparent text-zinc-500 hover:text-zinc-800')}>{t.label}</Link>
        ))}
      </nav>
      {tab === 'store' && <StoreInfoForm storeSlug={store.slug} storeName={store.name} profile={settings.profile} company={company!} />}
      {tab === 'look' && <ThemeEditor storeSlug={store.slug} theme={settings.theme} storeName={settings.profile.displayName || store.name} logoUrl={settings.profile.logoUrl} />}
      {tab === 'bill' && <BillSettingsForm storeSlug={store.slug} bill={settings.bill} hasGstin={!!company?.gstin} nextNo={formatBillNo(settings.bill.prefix, financialYear(new Date()), (counter?.last_seq ?? 0) + 1)} />}
      {tab === 'domains' && (
        <Card className="max-w-3xl">
          <CardHeader title="Your domains" description={`Open your store on your own domain too, e.g. shop.yourbrand.com. Your ${env.PLATFORM_DOMAIN} address keeps working.`} />
          <Domains storeId={store.id} apiUrl={`/api/admin/${store.slug}/domains`} seller platformRoot={env.PLATFORM_DOMAIN.toLowerCase().replace(/:\d+$/, '')} vercelAuto={vercelConfigured()}
            domains={(await listDomains(db, store.id)).map((x) => ({
              id: x.id, host: x.host, kind: x.kind, status: x.status, isPrimary: x.is_primary, records: x.verification?.records ?? [],
              mode: x.verification?.mode ?? null, lastError: x.last_error, lastChecked: x.last_checked_at ? new Date(x.last_checked_at).toISOString() : null,
            }))} />
        </Card>
      )}
      {tab === 'managers' && <ManagersPanel storeSlug={store.slug} managers={managers.map((m) => ({ ...m, verified_at: m.verified_at ? new Date(m.verified_at).toISOString() : null, last_sent_at: m.last_sent_at ? new Date(m.last_sent_at).toISOString() : null, created_at: new Date(m.created_at).toISOString() }))}
        admin={{ mobile: me?.mobile ?? null, verified: !!me?.mobile_verified_at }} />}
    </>
  )
}
