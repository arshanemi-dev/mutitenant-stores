import { FileText, ShieldCheck, Truck } from 'lucide-react'
import { cn } from '@/lib/shared/cn'
import type { StoreProfile } from '@/lib/shared/schemas'

const FOCUS = { top: 'object-top', center: 'object-center', bottom: 'object-bottom' } as const
/** Photo-only hero: height cap per screen size, so products always start near the top. */
export const HERO_MAX = 'max-h-[260px] sm:max-h-[380px] lg:max-h-[480px]'

/**
 * Home page banner. Settings → Store details → Hero: show/hide, photo, texts, the 3 highlight lines.
 * With a photo the text sits on a dark shade so it reads on any picture; without one it uses the theme colour.
 */
export function StoreHero({ profile: p, name }: { profile: StoreProfile; name: string }) {
  if (p.heroShow === false) return null
  const img = p.heroImageUrl
  // Photo only: no text, no dark shade. Full width at its own shape, but never taller than HERO_MAX —
  // a taller photo is trimmed to fit, keeping the part chosen in "Photo position".
  if (img && p.heroText === false) {
    return (
      <section className="bg-st-surface">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={img} srcSet={p.heroImageSmallUrl ? `${p.heroImageSmallUrl} 1000w, ${img} 2000w` : undefined} sizes="100vw" alt={p.bannerTitle || name} fetchPriority="high" className={cn('mx-auto block h-auto w-full max-w-[2000px] object-cover', HERO_MAX, FOCUS[p.heroImageFocus ?? 'center'])} />
      </section>
    )
  }
  const points = p.heroPoints !== false
  return (
    <section className={cn('relative overflow-hidden', img ? 'bg-zinc-900 text-white' : 'bg-st-primary text-st-on-primary')}>
      {img ? (
        <>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={img} srcSet={p.heroImageSmallUrl ? `${p.heroImageSmallUrl} 1000w, ${img} 2000w` : undefined} sizes="100vw" alt="" fetchPriority="high"
            className={cn('absolute inset-0 size-full object-cover', FOCUS[p.heroImageFocus ?? 'center'])} />
          <div className="pointer-events-none absolute inset-0 bg-gradient-to-r from-black/70 via-black/45 to-black/10" />
        </>
      ) : (
        <>
          <div className="pointer-events-none absolute inset-0 opacity-[0.12] [background-image:radial-gradient(currentColor_1px,transparent_1px)] [background-size:18px_18px]" />
          <div className="pointer-events-none absolute -right-24 -top-24 size-96 rounded-full bg-st-accent/30 blur-3xl" />
        </>
      )}
      <div className={cn('relative mx-auto flex max-w-7xl flex-col justify-center px-4 sm:px-6', img ? 'min-h-[300px] py-12 sm:min-h-[440px] sm:py-16' : 'py-12 sm:py-16')}>
        {p.tagline && <p className="text-xs font-semibold uppercase tracking-[0.18em] opacity-80">{p.tagline}</p>}
        <h1 className="mt-3 max-w-2xl text-3xl font-bold leading-tight tracking-tight sm:text-5xl [text-wrap:balance]">{p.bannerTitle || `Welcome to ${name}`}</h1>
        <p className="mt-4 max-w-xl text-base opacity-90 sm:text-lg">{p.bannerText || 'Browse the catalog, add to cart and get your GST bill on WhatsApp.'}</p>
        {points && (
          <div className="mt-8 flex flex-wrap gap-x-6 gap-y-2 text-sm opacity-90">
            <span className="inline-flex items-center gap-2"><FileText className="size-4" /> GST bill with every order</span>
            <span className="inline-flex items-center gap-2"><ShieldCheck className="size-4" /> Login with a one-time code</span>
            <span className="inline-flex items-center gap-2"><Truck className="size-4" /> Fast dispatch</span>
          </div>
        )}
      </div>
    </section>
  )
}
