import Link from 'next/link'
import { notFound } from 'next/navigation'
import { ArrowLeft } from 'lucide-react'
import { getDb } from '@/lib/server/db'
import { getCompany, getStoreById, getStoreSettings } from '@/lib/server/repos/stores'
import { suggestInvoiceNo } from '@/lib/server/repos/quotes'
import { cn } from '@/lib/shared/cn'
import { PageHeader } from '@/components/ui/Card'
import { StoreInfoForm } from '@/app/admin/[store]/settings/StoreInfoForm'
import { ThemeEditor } from '@/app/admin/[store]/settings/ThemeEditor'
import { BillSettingsForm } from '@/app/admin/[store]/settings/BillSettingsForm'

export const metadata = { title: 'Store settings' }

const TABS = [{ key: 'look', label: 'Theme & layout' }, { key: 'store', label: 'Store details' }, { key: 'bill', label: 'Bills' }] as const

export default async function MasterStoreSettings({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ tab?: string }> }) {
  const { id } = await params
  const { tab = 'look' } = await searchParams
  const store = await getStoreById(id)
  if (!store) notFound()
  const db = await getDb()
  const [settings, company] = await Promise.all([getStoreSettings(db, store), getCompany(db, store.admin_id)])
  const saveUrl = `/api/master/stores/${id}/settings`
  return (
    <>
      <PageHeader back={<Link href={`/master/stores/${id}`} className="inline-flex items-center gap-1 text-sm text-zinc-500 hover:text-zinc-900"><ArrowLeft className="size-4" /> {store.name}</Link>}
        title="Store settings" description="Everything the store owner can set, you can set here too. Changes show in the store at once." />
      <nav className="mb-6 flex gap-1 overflow-x-auto border-b border-zinc-200 no-scrollbar" aria-label="Settings sections">
        {TABS.map((t) => (
          <Link key={t.key} href={`/master/stores/${id}/settings?tab=${t.key}`} aria-current={tab === t.key ? 'page' : undefined}
            className={cn('-mb-px whitespace-nowrap border-b-2 px-3 py-2.5 text-sm font-medium transition', tab === t.key ? 'border-indigo-600 text-indigo-700' : 'border-transparent text-zinc-500 hover:text-zinc-800')}>{t.label}</Link>
        ))}
      </nav>
      {tab === 'look' && <ThemeEditor storeSlug={store.slug} theme={settings.theme} storeName={settings.profile.displayName || store.name} logoUrl={settings.profile.logoUrl} saveUrl={saveUrl} />}
      {tab === 'store' && <StoreInfoForm storeSlug={store.slug} storeName={store.name} profile={settings.profile} company={company!} saveUrl={saveUrl} apiBase={`/api/master/stores/${id}`} />}
      {tab === 'bill' && <BillSettingsForm storeSlug={store.slug} bill={settings.bill} hasGstin={!!company?.gstin} nextNo={await suggestInvoiceNo(db, store.id, settings.bill.prefix)} saveUrl={saveUrl} />}
    </>
  )
}
