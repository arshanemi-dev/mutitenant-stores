import Link from 'next/link'
import { Check, SlidersHorizontal, X } from 'lucide-react'
import { filterHref, pickedCount, toggled, type Option, type Picked } from '@/lib/shared/storeFilters'

type Group = { id: 'c' | 'col' | 'sz'; label: string; options: Option[] }

/** Multi-select filter bar for the store home. Plain links: works without JavaScript, and every view has its own URL. */
export function StoreFilters({ picked, keep, categories, colors, sizes, outOfStock }: {
  picked: Picked; keep: { q?: string; sort?: string }
  categories: Option[]; colors: Option[]; sizes: Option[]
  /** Some products are sold out, so "In stock only" means something. */
  outOfStock: boolean
}) {
  const groups: Group[] = [
    { id: 'c', label: 'Category', options: categories },
    { id: 'col', label: 'Colour', options: colors.length > 1 || picked.col.length ? colors : [] },
    { id: 'sz', label: 'Size', options: sizes.length > 1 || picked.sz.length ? sizes : [] },
  ].filter((g) => g.options.length > 0) as Group[]
  const showStock = outOfStock || picked.stock
  if (!groups.length && !showStock) return null
  const n = pickedCount(picked)
  const href = (p: Picked) => filterHref(p, keep)

  return (
    <div className="mt-4 rounded-st border border-st-border bg-st-card p-3 sm:p-4">
      <div className="mb-2 flex items-center justify-between gap-3">
        <p className="inline-flex items-center gap-1.5 text-sm font-semibold"><SlidersHorizontal className="size-4" /> Filters{n > 0 && <span className="rounded-full bg-st-primary px-1.5 text-xs leading-5 text-st-on-primary">{n}</span>}</p>
        {n > 0 && <Link href={href({ c: [], col: [], sz: [], stock: false })} scroll={false} className="inline-flex items-center gap-1 text-sm font-medium text-st-primary hover:underline"><X className="size-3.5" /> Clear all</Link>}
      </div>
      <div className="space-y-2">
        {groups.map((g) => (
          <div key={g.id} className="flex items-start gap-3">
            <span className="w-16 shrink-0 pt-2 text-xs font-semibold uppercase tracking-wide text-st-muted">{g.label}</span>
            <nav aria-label={g.label} className="flex min-w-0 flex-1 gap-1.5 overflow-x-auto pb-1 scrollbar-thin sm:flex-wrap">
              {g.options.map((o) => {
                const on = picked[g.id].includes(o.key)
                return (
                  <Link key={o.key} href={href(toggled(picked, g.id, o.key))} scroll={false} aria-pressed={on} rel="nofollow" className={chip(on)}>
                    {o.hex ? <span className="size-3.5 shrink-0 rounded-full border border-black/15" style={{ background: o.hex }} /> : on && <Check className="size-3.5" strokeWidth={3} />}
                    {o.label}<span className={on ? 'opacity-80' : 'text-st-muted'}>{o.count}</span>
                  </Link>
                )
              })}
            </nav>
          </div>
        ))}
        {showStock && (
          <div className="flex items-start gap-3">
            <span className="w-16 shrink-0 pt-2 text-xs font-semibold uppercase tracking-wide text-st-muted">Stock</span>
            <Link href={href({ ...picked, stock: !picked.stock })} scroll={false} aria-pressed={picked.stock} rel="nofollow" className={chip(picked.stock)}>
              {picked.stock && <Check className="size-3.5" strokeWidth={3} />}In stock only
            </Link>
          </div>
        )}
      </div>
    </div>
  )
}

const chip = (on: boolean) => 'inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full border px-3 text-sm font-medium transition ' +
  (on ? 'border-st-primary bg-st-primary text-st-on-primary' : 'border-st-border bg-st-bg hover:border-st-primary')
