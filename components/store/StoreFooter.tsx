import { Mail, MapPin, MessageCircle } from 'lucide-react'
import { stateName } from '@/lib/shared/gstin'
import { PLATFORM_NAME } from '@/lib/shared/brand'
import type { Storefront } from '@/lib/server/repos/stores'

export function StoreFooter({ sf }: { sf: Storefront }) {
  const c = sf.company
  const p = sf.settings.profile
  return (
    <footer className="mt-16 border-t border-st-border bg-st-surface">
      <div className="mx-auto grid max-w-7xl gap-8 px-4 py-10 sm:grid-cols-3 sm:px-6">
        <div>
          <p className="font-bold">{c.companyName}</p>
          {c.gstin && <p className="mt-1 font-mono text-xs text-st-muted">GSTIN {c.gstin}</p>}
          {p.tagline && <p className="mt-3 text-sm text-st-muted">{p.tagline}</p>}
        </div>
        <div className="space-y-2 text-sm text-st-muted">
          <p className="flex gap-2"><MapPin className="mt-0.5 size-4 shrink-0" /> {[c.address1, c.address2, `${c.city} ${c.pincode}`, stateName(c.stateCode)].filter(Boolean).join(', ')}</p>
        </div>
        <div className="space-y-2 text-sm text-st-muted">
          {(p.contactWhatsapp || c.mobile) && <a className="flex gap-2 hover:text-st-text" href={`https://wa.me/${(p.contactWhatsapp || c.mobile)!.replace(/\D/g, '')}`} target="_blank" rel="noopener"><MessageCircle className="mt-0.5 size-4 shrink-0" /> {p.contactWhatsapp || c.mobile}</a>}
          {(p.contactEmail || c.email) && <a className="flex gap-2 hover:text-st-text" href={`mailto:${p.contactEmail || c.email}`}><Mail className="mt-0.5 size-4 shrink-0" /> {p.contactEmail || c.email}</a>}
        </div>
      </div>
      <div className="border-t border-st-border py-4 text-center text-xs text-st-muted">© {new Date().getFullYear()} {c.companyName} · Store by {PLATFORM_NAME}</div>
    </footer>
  )
}
