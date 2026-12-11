import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { getStorefront } from '@/lib/server/repos/stores'
import { currentCustomer } from '@/lib/server/storefront'
import { getDb } from '@/lib/server/db'
import { openOrderSummary } from '@/lib/server/repos/quotes'
import { themeCssVars } from '@/lib/shared/theme'
import { ToastProvider } from '@/components/ui/Toast'
import { CartProvider } from '@/components/store/Cart'
import { StoreHeader } from '@/components/store/StoreHeader'
import { StoreFooter } from '@/components/store/StoreFooter'
import { WishlistProvider } from '@/components/store/Wishlist'
import { wishlistIds } from '@/lib/server/repos/wishlist'

type P = { params: Promise<{ site: string }> }

export async function generateMetadata({ params }: P): Promise<Metadata> {
  const sf = await getStorefront(decodeURIComponent((await params).site))
  if (!sf) return { title: 'Store not found' }
  const name = sf.settings.profile.displayName || sf.store.name
  return {
    title: { absolute: name, template: `%s · ${name}` },
    description: sf.settings.profile.tagline ?? `${name} — order online and get your GST bill on WhatsApp.`,
    robots: { index: sf.store.status === 'active', follow: true },
    icons: sf.settings.profile.logoUrl ? { icon: sf.settings.profile.logoUrl } : undefined,
  }
}

export default async function StoreLayout({ children, params }: P & { children: React.ReactNode }) {
  const sf = await getStorefront(decodeURIComponent((await params).site))
  if (!sf || sf.store.status === 'suspended') notFound()
  const customer = await currentCustomer(sf.store.id)
  const db = await getDb()
  const [open, saved] = customer
    ? await Promise.all([openOrderSummary(db, sf.store.id, customer.id), wishlistIds(db, sf.store.id, customer.id)])
    : [null, [] as string[]]
  const who = customer ? { name: customer.name || customer.company_name || '', login: customer.mobile ?? customer.email ?? '' } : null
  const t = sf.settings.theme
  // Every value here was checked by the theme schema (hex colours, a known font, a number), so it is safe in CSS.
  const vars = Object.entries(themeCssVars(t)).map(([k, v]) => `${k}:${v}`).join(';')
  const css = `:root{${vars};color-scheme:${t.mode}}html{font-size:${(t.fontScale * 100).toFixed(2)}%}body{background:var(--st-bg)}`
  const name = sf.settings.profile.displayName || sf.store.name
  return (
    <ToastProvider>
      <style dangerouslySetInnerHTML={{ __html: css }} />
      <CartProvider storeId={sf.store.id} initialOpen={open}>
        <WishlistProvider key={customer?.id ?? 'guest'} enabled={!!customer} initial={saved}>
          <div className="flex min-h-dvh flex-col bg-st-bg font-st text-st-text antialiased">
            <StoreHeader name={name} logo={sf.settings.profile.logoUrl} customer={who} />
            <main className="flex-1">{children}</main>
            <StoreFooter sf={sf} />
          </div>
        </WishlistProvider>
      </CartProvider>
    </ToastProvider>
  )
}
