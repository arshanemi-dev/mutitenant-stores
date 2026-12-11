import Link from 'next/link'
import { ImageOff } from 'lucide-react'
import { formatINR } from '@/lib/shared/money'
import { WishButton } from './Wishlist'

export type Card = { id: string; slug: string; title: string; priceMin: number; priceMax: number; mrpPaise: number | null; image: string | null; colors: Array<{ value: string; hex: string }>; inStock: boolean }

export function ProductCard({ p, priority }: { p: Card; priority?: boolean }) {
  const off = p.mrpPaise && p.mrpPaise > p.priceMin ? Math.round((1 - p.priceMin / Number(p.mrpPaise)) * 100) : 0
  return (
    <div className="relative flex">
    <WishButton productId={p.id} title={p.title} size="sm" className="absolute right-2.5 top-2.5 z-10" />
    <Link href={`/p/${p.slug}`} className="group flex flex-1 flex-col overflow-hidden rounded-st-lg border border-st-border bg-st-card transition hover:-translate-y-0.5 hover:shadow-xl hover:shadow-black/5">
      <div className="relative aspect-[4/5] overflow-hidden bg-st-surface">
        {p.image ? <img src={p.image} alt={p.title} loading={priority ? 'eager' : 'lazy'} className="size-full object-cover transition duration-500 group-hover:scale-[1.03]" /> : <span className="grid size-full place-items-center text-st-muted"><ImageOff className="size-6" /></span>}
        {off >= 5 && <span className="absolute left-2.5 top-2.5 rounded-st bg-st-accent px-2 py-0.5 text-xs font-bold text-st-on-accent">{off}% off</span>}
        {!p.inStock && <span className="absolute inset-x-0 bottom-0 bg-black/60 py-1.5 text-center text-xs font-semibold text-white">Out of stock</span>}
      </div>
      <div className="flex flex-1 flex-col gap-1.5 p-3 sm:p-4">
        <h3 className="line-clamp-2 text-sm font-medium leading-snug sm:text-[15px]">{p.title}</h3>
        <div className="mt-auto flex items-baseline gap-2">
          <span className="text-base font-bold tabular-nums sm:text-lg">{formatINR(p.priceMin, { decimals: false })}{p.priceMax > p.priceMin && <span className="text-sm font-medium text-st-muted"> onwards</span>}</span>
          {off >= 5 && <span className="text-xs text-st-muted line-through tabular-nums">{formatINR(Number(p.mrpPaise), { decimals: false })}</span>}
        </div>
        {p.colors.length > 0 && (
          <div className="flex items-center gap-1.5" aria-label={`${p.colors.length} colours`}>
            {p.colors.slice(0, 6).map((c) => <span key={c.value} title={c.value} className="size-3.5 rounded-full ring-1 ring-black/10" style={{ background: c.hex }} />)}
            {p.colors.length > 6 && <span className="text-xs text-st-muted">+{p.colors.length - 6}</span>}
          </div>
        )}
      </div>
    </Link>
    </div>
  )
}
