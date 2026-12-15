import Link from 'next/link'
import { BadgeCheck, Mail, MapPin, MessageCircle, Phone } from 'lucide-react'
import { stateName } from '@/lib/shared/gstin'
import { PLATFORM_NAME } from '@/lib/shared/brand'
import type { Storefront } from '@/lib/server/repos/stores'

const initials = (s: string) => s.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join('') || 'S'

function Col({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div>
      <p className="text-xs font-semibold uppercase tracking-[0.14em] text-st-text">{title}</p>
      <ul className="mt-4 space-y-2.5 text-sm text-st-muted">{children}</ul>
    </div>
  )
}
const L = ({ href, children }: { href: string; children: React.ReactNode }) => (
  <li><Link href={href} className="transition-colors hover:text-st-primary">{children}</Link></li>
)

/** Store footer: brand + GST, shop links, company & policies, contact. Same for every seller, filled with their details. */
export function StoreFooter({ sf }: { sf: Storefront }) {
  const c = sf.company
  const p = sf.settings.profile
  const name = p.displayName || sf.store.name
  const wa = p.contactWhatsapp || c.mobile
  const email = p.contactEmail || c.email
  const waLink = wa ? `https://wa.me/${wa.replace(/\D/g, '').replace(/^(\d{10})$/, '91$1')}` : null
  const address = [c.address1, c.address2, `${c.city} - ${c.pincode}`, stateName(c.stateCode)].filter(Boolean).join(', ')
  const year = new Date().getFullYear()

  return (
    <footer className="mt-16 border-t border-st-border bg-st-surface">
      <div className="mx-auto grid max-w-7xl gap-10 px-4 py-12 sm:grid-cols-2 sm:px-6 lg:grid-cols-[1.4fr_1fr_1fr_1.4fr]">
        {/* Brand */}
        <div>
          <Link href="/" className="inline-flex items-center gap-3">
            {p.logoUrl
              // eslint-disable-next-line @next/next/no-img-element
              ? <img src={p.logoUrl} alt="" className="size-11 rounded-st object-contain" />
              : <span className="grid size-11 place-items-center rounded-st bg-st-primary text-sm font-bold text-st-on-primary">{initials(name)}</span>}
            <span className="text-lg font-bold tracking-tight text-st-text">{name}</span>
          </Link>
          {p.tagline && <p className="mt-4 max-w-xs text-sm leading-relaxed text-st-muted">{p.tagline}</p>}
          {c.gstin && (
            <p className="mt-4 inline-flex items-center gap-1.5 rounded-full border border-st-border bg-st-card px-3 py-1 text-xs text-st-muted">
              <BadgeCheck className="size-3.5 text-emerald-600" /> GST registered · <span className="font-mono">{c.gstin}</span>
            </p>
          )}
          {waLink && (
            <a href={waLink} target="_blank" rel="noopener" className="mt-5 flex w-fit items-center gap-2 rounded-st bg-[#25D366] px-4 py-2 text-sm font-semibold text-white shadow-sm transition hover:brightness-105">
              <MessageCircle className="size-4" /> Chat on WhatsApp
            </a>
          )}
        </div>

        <Col title="Shop">
          <L href="/">All products</L>
          <L href="/wishlist">Wishlist</L>
          <L href="/cart">Cart</L>
          <L href="/orders">My orders</L>
          <L href="/account">My account</L>
        </Col>

        <Col title="Company">
          <L href="/about">About us</L>
          <L href="/terms">Terms & Conditions</L>
          <L href="/privacy">Privacy Policy</L>
        </Col>

        <Col title="Contact">
          <li className="flex gap-2.5"><MapPin className="mt-0.5 size-4 shrink-0 text-st-primary" /><span>{c.companyName}<br />{address}</span></li>
          {wa && <li><a href={waLink!} target="_blank" rel="noopener" className="flex gap-2.5 hover:text-st-primary"><Phone className="mt-0.5 size-4 shrink-0 text-st-primary" />{wa}</a></li>}
          {email && <li><a href={`mailto:${email}`} className="flex min-w-0 gap-2.5 hover:text-st-primary"><Mail className="mt-0.5 size-4 shrink-0 text-st-primary" /><span className="truncate">{email}</span></a></li>}
        </Col>
      </div>

      <div className="border-t border-st-border">
        <div className="mx-auto flex max-w-7xl flex-col items-center gap-2 px-4 py-5 text-xs text-st-muted sm:flex-row sm:justify-between sm:px-6">
          <p>© {year} {c.companyName}. All rights reserved.</p>
          <p className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1">
            <Link href="/terms" className="hover:text-st-text">Terms</Link>
            <Link href="/privacy" className="hover:text-st-text">Privacy</Link>
            <Link href="/about" className="hover:text-st-text">About us</Link>
            <span>Store by {PLATFORM_NAME}</span>
          </p>
        </div>
      </div>
    </footer>
  )
}
