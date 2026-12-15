import Link from 'next/link'
import { FileText, ShieldCheck } from 'lucide-react'
import { stateName } from '@/lib/shared/gstin'
import { PLATFORM_NAME } from '@/lib/shared/brand'
import { LEGAL_UPDATED, privacyOf, termsOf, type LegalCtx } from '@/lib/shared/legal'
import type { Storefront } from '@/lib/server/repos/stores'

export function legalCtx(sf: Storefront): LegalCtx {
  const c = sf.company
  const p = sf.settings.profile
  return {
    company: c.companyName, store: p.displayName || sf.store.name, city: c.city, state: stateName(c.stateCode) ?? c.stateCode, gstin: c.gstin,
    email: p.contactEmail || c.email, phone: p.contactWhatsapp || c.mobile, platform: PLATFORM_NAME, billTerms: sf.settings.bill.terms,
  }
}

const slug = (t: string) => t.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')

/** Terms or Privacy page of a store: same text for every seller, with their own details filled in. */
export function LegalPage({ sf, kind }: { sf: Storefront; kind: 'terms' | 'privacy' }) {
  const ctx = legalCtx(sf)
  const sections = kind === 'terms' ? termsOf(ctx) : privacyOf(ctx)
  const title = kind === 'terms' ? 'Terms & Conditions' : 'Privacy Policy'
  const Icon = kind === 'terms' ? FileText : ShieldCheck
  return (
    <div className="mx-auto max-w-5xl px-4 py-10 sm:px-6">
      <header className="flex items-start gap-4">
        <span className="grid size-12 shrink-0 place-items-center rounded-st-lg bg-st-primary/10 text-st-primary"><Icon className="size-6" /></span>
        <div>
          <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">{title}</h1>
          <p className="mt-1 text-sm text-st-muted">{ctx.company} · Last updated {LEGAL_UPDATED}</p>
        </div>
      </header>
      <div className="mt-8 grid gap-8 lg:grid-cols-[220px_1fr]">
        <nav aria-label="On this page" className="hidden lg:block">
          <ol className="sticky top-24 space-y-1.5 border-l border-st-border text-sm">
            {sections.map((s) => <li key={s.title}><a href={`#${slug(s.title)}`} className="-ml-px block border-l border-transparent pl-3 text-st-muted hover:border-st-primary hover:text-st-text">{s.title}</a></li>)}
          </ol>
        </nav>
        <article className="space-y-8 rounded-st-lg border border-st-border bg-st-card p-5 sm:p-8">
          {sections.map((s, i) => (
            <section key={s.title} id={slug(s.title)} className="scroll-mt-24">
              <h2 className="text-lg font-semibold tracking-tight"><span className="mr-2 text-st-muted tabular-nums">{i + 1}.</span>{s.title}</h2>
              <div className="mt-3 space-y-3 text-[15px] leading-relaxed text-st-muted">
                {s.body.map((b, j) => Array.isArray(b)
                  ? <ul key={j} className="list-disc space-y-1.5 pl-5 marker:text-st-primary">{b.map((li) => <li key={li}>{li}</li>)}</ul>
                  : <p key={j}>{b}</p>)}
              </div>
            </section>
          ))}
          <p className="border-t border-st-border pt-6 text-sm text-st-muted">
            See also: {kind === 'terms' ? <Link href="/privacy" className="font-medium text-st-primary hover:underline">Privacy Policy</Link> : <Link href="/terms" className="font-medium text-st-primary hover:underline">Terms & Conditions</Link>} · <Link href="/about" className="font-medium text-st-primary hover:underline">About us</Link>
          </p>
        </article>
      </div>
    </div>
  )
}
