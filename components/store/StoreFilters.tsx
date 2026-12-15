'use client'

import { useEffect, useId, useMemo, useRef, useState, useTransition } from 'react'
import { createPortal } from 'react-dom'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { ArrowUpDown, Check, ChevronDown, Search, SlidersHorizontal, X } from 'lucide-react'
import {
  SORTS, emptyPicked, filterHref, matches, optionCounts, pickedCount, toggled,
  type Fact, type SortValue, type FilterGroup, type Picked,
} from '@/lib/shared/storeFilters'

type Keep = { q?: string; sort?: string }
const money = (r: number) => `₹${r.toLocaleString('en-IN')}`

/**
 * The store's product toolbar: heading, then search and a "Filters" button on one line. The button opens
 * a panel with sorting and every filter group (multi-select, live counts, Apply). Below: quick category
 * chips and the picked filters as removable chips.
 */
export function StoreFilters({ groups, facts, picked, keep, priceBounds, heading, search }: {
  groups: FilterGroup[]; facts: Fact[]; picked: Picked; keep: Keep; priceBounds: [number, number]
  heading: React.ReactNode; search: React.ReactNode
}) {
  const [open, setOpen] = useState(false)
  const n = pickedCount(picked)
  const cats = groups.find((g) => g.key === 'c')
  const href = (p: Picked) => filterHref(p, keep)
  const labelOf = (g: string, v: string) => groups.find((x) => x.key === g)?.options.find((o) => o.key === v)
  const hasPrice = priceBounds[1] > priceBounds[0]

  const active: Array<{ key: string; label: React.ReactNode; to: Picked }> = []
  for (const g of groups) for (const v of picked.o[g.key] ?? []) {
    const o = labelOf(g.key, v)
    active.push({ key: `${g.key}:${v}`, to: toggled(picked, g.key, v), label: <>{o?.hex && <span className="size-3 rounded-full border border-black/15" style={{ background: o.hex }} />}{g.key === 'c' ? '' : <span className="text-st-muted">{g.label}:</span>}{o?.label ?? v}</> })
  }
  if (picked.pmin != null || picked.pmax != null) {
    active.push({ key: 'price', to: { ...picked, pmin: null, pmax: null }, label: <>{picked.pmin != null && picked.pmax != null ? `${money(picked.pmin)} – ${money(picked.pmax)}` : picked.pmin != null ? `From ${money(picked.pmin)}` : `Up to ${money(picked.pmax!)}`}</> })
  }
  if (picked.stock) active.push({ key: 'stock', to: { ...picked, stock: false }, label: 'In stock' })
  const sortLabel = SORTS.find((x) => x.value === (keep.sort ?? ''))
  const sorted = !!keep.sort && !!sortLabel

  return (
    <div>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        {heading}
        <div className="flex items-center gap-2">
          {search}
          <button type="button" onClick={() => setOpen(true)} aria-haspopup="dialog" aria-label={n ? `Filters and sort, ${n} on` : 'Filters and sort'}
            className="inline-flex h-10 shrink-0 items-center gap-1.5 rounded-st border border-st-border bg-st-card px-3 text-sm font-semibold transition hover:border-st-primary">
            <SlidersHorizontal className="size-4" /><span className="hidden sm:inline">Filters</span>
            {(n > 0 || sorted) && <span className="grid min-w-5 place-items-center rounded-full bg-st-primary px-1 text-xs leading-5 text-st-on-primary">{n + (sorted ? 1 : 0)}</span>}
          </button>
        </div>
      </div>
      {cats && (
        <div className="-mx-4 mt-4 flex items-center gap-2 overflow-x-auto px-4 pb-1 scrollbar-thin sm:mx-0 sm:flex-wrap sm:px-0">
          <Link href={href({ ...picked, o: { ...picked.o, c: [] } })} scroll={false} className={chip(!(picked.o.c ?? []).length)}>All</Link>
          {cats.options.map((o) => {
            const on = (picked.o.c ?? []).includes(o.key)
            return <Link key={o.key} href={href(toggled(picked, 'c', o.key))} scroll={false} rel="nofollow" aria-pressed={on} className={chip(on)}>{on && <Check className="size-3.5" strokeWidth={3} />}{o.label}</Link>
          })}
        </div>
      )}
      {(active.length > 0 || sorted) && (
        <div className="mt-2 flex flex-wrap items-center gap-1.5">
          {sorted && (
            <Link href={filterHref(picked, { q: keep.q })} scroll={false} rel="nofollow" aria-label="Remove sorting"
              className="inline-flex h-7 items-center gap-1 rounded-full bg-st-primary/10 px-2.5 text-xs font-medium text-st-text hover:bg-st-primary/20">
              <ArrowUpDown className="size-3" />{sortLabel!.label}<X className="size-3" />
            </Link>
          )}
          {active.map((a) => (
            <Link key={a.key} href={href(a.to)} scroll={false} rel="nofollow" aria-label="Remove filter"
              className="inline-flex h-7 items-center gap-1 rounded-full bg-st-primary/10 px-2.5 text-xs font-medium text-st-text hover:bg-st-primary/20">
              {a.label}<X className="size-3" />
            </Link>
          ))}
          <Link href={filterHref(emptyPicked(), { q: keep.q })} scroll={false} className="ml-1 text-xs font-semibold text-st-primary hover:underline">Clear all</Link>
        </div>
      )}
      {open && <FilterPanel groups={groups} facts={facts} picked={picked} keep={keep} priceBounds={hasPrice ? priceBounds : null} onClose={() => setOpen(false)} />}
    </div>
  )
}

function FilterPanel({ groups, facts, picked, keep, priceBounds, onClose }: {
  groups: FilterGroup[]; facts: Fact[]; picked: Picked; keep: Keep; priceBounds: [number, number] | null; onClose: () => void
}) {
  const router = useRouter()
  const [pending, start] = useTransition()
  const [draft, setDraft] = useState<Picked>(picked)
  const [sort, setSort] = useState<SortValue>((keep.sort ?? '') as SortValue)
  const ref = useRef<HTMLDivElement>(null)
  const id = useId()
  const close = useRef(onClose)
  close.current = onClose
  const total = useMemo(() => facts.filter((f) => matches(f, draft)).length, [facts, draft])
  const inStock = useMemo(() => facts.filter((f) => matches(f, draft, 'stock') && f.s).length, [facts, draft])
  const showStock = facts.some((f) => !f.s) || draft.stock

  useEffect(() => {
    const before = document.activeElement as HTMLElement | null
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') close.current() }
    document.addEventListener('keydown', onKey)
    const overflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    ref.current?.focus()
    return () => { document.removeEventListener('keydown', onKey); document.body.style.overflow = overflow; before?.focus?.() }
  }, [])

  function apply() {
    start(() => { router.push(filterHref(draft, { q: keep.q, sort: sort || undefined }), { scroll: false }) })
    onClose()
  }

  return createPortal(
    <div className="fixed inset-0 z-50 flex items-end font-st sm:items-stretch sm:justify-end" role="presentation">
      <div className="absolute inset-0 animate-fade-in bg-black/50 backdrop-blur-[2px]" onClick={onClose} />
      <div ref={ref} role="dialog" aria-modal="true" aria-labelledby={id} tabIndex={-1}
        className="relative flex max-h-[92dvh] w-full flex-col rounded-t-st-lg bg-st-card text-st-text shadow-2xl outline-none animate-slide-up sm:max-h-none sm:max-w-md sm:rounded-none">
        <div className="flex items-center justify-between gap-3 border-b border-st-border px-5 py-4">
          <div>
            <h2 id={id} className="text-lg font-bold">Sort and filter</h2>
            <p className="text-xs text-st-muted">{total} of {facts.length} products</p>
          </div>
          <button type="button" onClick={onClose} className="-m-1 rounded-full p-1.5 text-st-muted hover:bg-st-primary/10 hover:text-st-text" aria-label="Close"><X className="size-5" /></button>
        </div>

        <div className="flex-1 divide-y divide-st-border overflow-y-auto overscroll-contain px-5 scrollbar-thin">
          <section className="py-4">
            <p className="text-sm font-semibold">Sort by</p>
            <div className="mt-3 flex flex-wrap gap-2" role="radiogroup" aria-label="Sort by">
              {SORTS.map((o) => (
                <button key={o.value} type="button" role="radio" aria-checked={sort === o.value} onClick={() => setSort(o.value)} className={chip(sort === o.value) + ' !h-8 !text-xs'}>
                  {sort === o.value && <Check className="size-3.5" strokeWidth={3} />}{o.label}
                </button>
              ))}
            </div>
          </section>
          {groups.map((g, i) => (
            <GroupSection key={g.key} group={g} picked={draft} counts={optionCounts(facts, draft, g.key)} defaultOpen={i < 3 || !!draft.o[g.key]?.length}
              onToggle={(v) => setDraft((d) => toggled(d, g.key, v))} onClear={() => setDraft((d) => ({ ...d, o: { ...d.o, [g.key]: [] } }))} />
          ))}
          {priceBounds && <PriceSection bounds={priceBounds} draft={draft} setDraft={setDraft} />}
          {showStock && (
            <section className="py-4">
              <label className="flex cursor-pointer items-center justify-between gap-3">
                <span><span className="block text-sm font-semibold">In stock only</span><span className="text-xs text-st-muted">Hide sold-out products · {inStock}</span></span>
                <input type="checkbox" checked={draft.stock} onChange={(e) => setDraft((d) => ({ ...d, stock: e.target.checked }))} className="peer sr-only" />
                <span className="relative h-6 w-11 shrink-0 rounded-full bg-st-border transition peer-checked:bg-st-primary peer-focus-visible:ring-4 peer-focus-visible:ring-st-primary/20 after:absolute after:left-0.5 after:top-0.5 after:size-5 after:rounded-full after:bg-white after:shadow after:transition peer-checked:after:translate-x-5" />
              </label>
            </section>
          )}
        </div>

        <div className="flex items-center gap-3 border-t border-st-border px-5 py-3.5 pb-[max(0.875rem,env(safe-area-inset-bottom))]">
          <button type="button" onClick={() => { setDraft(emptyPicked()); setSort('') }} disabled={!pickedCount(draft) && !sort}
            className="h-11 rounded-st px-3 text-sm font-semibold text-st-text underline-offset-4 hover:underline disabled:opacity-40">Clear all</button>
          <button type="button" onClick={apply} disabled={pending || total === 0}
            className="h-11 flex-1 rounded-st bg-st-primary px-4 text-sm font-semibold text-st-on-primary shadow-sm transition hover:opacity-95 disabled:opacity-50">
            {total === 0 ? 'No products match' : `Apply · show ${total} product${total === 1 ? '' : 's'}`}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  )
}

const SHOW = 12

function GroupSection({ group: g, picked, counts, defaultOpen, onToggle, onClear }: {
  group: FilterGroup; picked: Picked; counts: Map<string, number>; defaultOpen: boolean
  onToggle: (v: string) => void; onClear: () => void
}) {
  const [open, setOpen] = useState(defaultOpen)
  const [find, setFind] = useState('')
  const [all, setAll] = useState(false)
  const sel = picked.o[g.key] ?? []
  const q = find.trim().toLowerCase()
  const shown = g.options.filter((o) => !q || o.label.toLowerCase().includes(q))
  const visible = all || q ? shown : shown.slice(0, SHOW)
  const body = `${g.key}-options`

  return (
    <section className="py-4">
      <div className="flex items-center justify-between gap-2">
        <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} aria-controls={body} className="flex flex-1 items-center gap-2 text-left">
          <span className="text-sm font-semibold">{g.label}</span>
          {sel.length > 0 && <span className="rounded-full bg-st-primary px-1.5 text-[11px] font-semibold leading-[18px] text-st-on-primary">{sel.length}</span>}
          <ChevronDown className={`ml-auto size-4 text-st-muted transition ${open ? 'rotate-180' : ''}`} />
        </button>
        {sel.length > 0 && <button type="button" onClick={onClear} className="text-xs font-semibold text-st-primary hover:underline">Clear</button>}
      </div>
      {open && (
        <div id={body} className="mt-3">
          {g.options.length > SHOW && (
            <label className="relative mb-3 block">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-st-muted" />
              <input value={find} onChange={(e) => setFind(e.target.value)} placeholder={`Find ${g.label.toLowerCase()}`} aria-label={`Find ${g.label}`}
                className="h-9 w-full rounded-st border border-st-border bg-st-bg pl-8 pr-3 text-sm outline-none focus:border-st-primary" />
            </label>
          )}
          {g.kind === 'color' ? (
            <div className="grid grid-cols-4 gap-2 sm:grid-cols-5">
              {visible.map((o) => {
                const on = sel.includes(o.key), c = counts.get(o.key) ?? 0
                return (
                  <button key={o.key} type="button" onClick={() => onToggle(o.key)} disabled={!on && c === 0} aria-pressed={on} title={o.label}
                    className={`flex flex-col items-center gap-1 rounded-st border p-2 text-center transition disabled:opacity-35 ${on ? 'border-st-primary bg-st-primary/10' : 'border-transparent hover:border-st-border'}`}>
                    <span className="relative grid size-8 place-items-center rounded-full border border-black/15 shadow-inner" style={{ background: o.hex ?? '#ddd' }}>
                      {on && <Check className="size-4 text-white drop-shadow-[0_0_2px_rgba(0,0,0,.8)]" strokeWidth={3} />}
                    </span>
                    <span className="line-clamp-1 w-full text-[11px] font-medium">{o.label}</span>
                    <span className="text-[10px] text-st-muted">{c}</span>
                  </button>
                )
              })}
            </div>
          ) : g.kind === 'size' ? (
            <div className="flex flex-wrap gap-2">
              {visible.map((o) => {
                const on = sel.includes(o.key), c = counts.get(o.key) ?? 0
                return (
                  <button key={o.key} type="button" onClick={() => onToggle(o.key)} disabled={!on && c === 0} aria-pressed={on}
                    className={`inline-flex h-9 min-w-11 items-center justify-center gap-1 rounded-st border px-3 text-sm font-medium transition disabled:opacity-35 disabled:line-through ${on ? 'border-st-primary bg-st-primary text-st-on-primary' : 'border-st-border hover:border-st-primary'}`}>
                    {o.label}<span className={`text-[11px] ${on ? 'opacity-80' : 'text-st-muted'}`}>{c}</span>
                  </button>
                )
              })}
            </div>
          ) : (
            <ul className="space-y-0.5">
              {visible.map((o) => {
                const on = sel.includes(o.key), c = counts.get(o.key) ?? 0
                return (
                  <li key={o.key}>
                    <label className={`flex cursor-pointer items-center gap-3 rounded-st px-2 py-2 hover:bg-st-primary/5 ${!on && c === 0 ? 'pointer-events-none opacity-40' : ''}`}>
                      <input type="checkbox" checked={on} onChange={() => onToggle(o.key)} disabled={!on && c === 0} className="size-4 rounded accent-[var(--color-st-primary)]" />
                      <span className="flex-1 text-sm">{o.label}</span>
                      <span className="text-xs tabular-nums text-st-muted">{c}</span>
                    </label>
                  </li>
                )
              })}
            </ul>
          )}
          {!q && shown.length > SHOW && (
            <button type="button" onClick={() => setAll(!all)} className="mt-2 text-xs font-semibold text-st-primary hover:underline">
              {all ? 'Show less' : `Show all ${shown.length}`}
            </button>
          )}
          {q && shown.length === 0 && <p className="text-xs text-st-muted">No {g.label.toLowerCase()} matches “{find}”.</p>}
        </div>
      )}
    </section>
  )
}

function PriceSection({ bounds, draft, setDraft }: { bounds: [number, number]; draft: Picked; setDraft: React.Dispatch<React.SetStateAction<Picked>> }) {
  const [lo, hi] = bounds
  // Four quick bands across the store's own price range, on round numbers.
  const step = Math.max(50, Math.round((hi - lo) / 4 / 50) * 50)
  const bands: Array<[number | null, number | null]> = []
  for (let a = Math.floor(lo / 50) * 50; a < hi && bands.length < 4; a += step) bands.push([bands.length ? a : null, bands.length === 3 ? null : a + step])
  const num = (s: string) => (s === '' ? null : Math.max(0, Math.round(Number(s)) || 0))
  const sameBand = (b: [number | null, number | null]) => draft.pmin === b[0] && draft.pmax === b[1]
  // Slider: handles snap to round steps; at either end the limit is off (null).
  const sliderStep = hi - lo > 2000 ? 50 : hi - lo > 200 ? 10 : 1
  const from = Math.min(Math.max(draft.pmin ?? lo, lo), hi), to = Math.max(Math.min(draft.pmax ?? hi, hi), lo)
  const pct = (v: number) => (hi > lo ? ((v - lo) / (hi - lo)) * 100 : 0)

  return (
    <section className="py-4">
      <div className="flex items-center justify-between">
        <span className="text-sm font-semibold">Price</span>
        {(draft.pmin != null || draft.pmax != null) && <button type="button" onClick={() => setDraft((d) => ({ ...d, pmin: null, pmax: null }))} className="text-xs font-semibold text-st-primary hover:underline">Clear</button>}
      </div>
      <div className="relative mx-2.5 mt-4 h-6">
        <div className="absolute inset-x-0 top-1/2 h-1.5 -translate-y-1/2 rounded-full bg-st-border" />
        <div className="absolute top-1/2 h-1.5 -translate-y-1/2 rounded-full bg-st-primary" style={{ left: `${pct(from)}%`, right: `${100 - pct(to)}%` }} />
        <input type="range" className="dual-range" min={lo} max={hi} step={sliderStep} value={from} aria-label="Lowest price"
          onChange={(e) => { const v = Math.min(Number(e.target.value), to); setDraft((d) => ({ ...d, pmin: v <= lo ? null : v })) }} />
        <input type="range" className="dual-range" min={lo} max={hi} step={sliderStep} value={to} aria-label="Highest price"
          onChange={(e) => { const v = Math.max(Number(e.target.value), from); setDraft((d) => ({ ...d, pmax: v >= hi ? null : v })) }} />
      </div>
      <div className="mt-1 flex justify-between text-[11px] text-st-muted"><span>{money(lo)}</span><span>{money(hi)}</span></div>
      <div className="mt-3 flex items-center gap-2">
        <label className="relative flex-1"><span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm text-st-muted">₹</span>
          <input inputMode="numeric" aria-label="Lowest price" placeholder={`${lo}`} value={draft.pmin ?? ''} onChange={(e) => setDraft((d) => ({ ...d, pmin: num(e.target.value.replace(/\D/g, '')) }))}
            className="h-10 w-full rounded-st border border-st-border bg-st-bg pl-7 pr-2 text-sm outline-none focus:border-st-primary" /></label>
        <span className="text-st-muted">–</span>
        <label className="relative flex-1"><span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm text-st-muted">₹</span>
          <input inputMode="numeric" aria-label="Highest price" placeholder={`${hi}`} value={draft.pmax ?? ''} onChange={(e) => setDraft((d) => ({ ...d, pmax: num(e.target.value.replace(/\D/g, '')) }))}
            className="h-10 w-full rounded-st border border-st-border bg-st-bg pl-7 pr-2 text-sm outline-none focus:border-st-primary" /></label>
      </div>
      {bands.length > 1 && (
        <div className="mt-2.5 flex flex-wrap gap-1.5">
          {bands.map((b, i) => (
            <button key={i} type="button" onClick={() => setDraft((d) => (sameBand(b) ? { ...d, pmin: null, pmax: null } : { ...d, pmin: b[0], pmax: b[1] }))} aria-pressed={sameBand(b)}
              className={chip(sameBand(b)) + ' !h-8 !text-xs'}>
              {b[0] == null ? `Under ${money(b[1]!)}` : b[1] == null ? `${money(b[0])}+` : `${money(b[0])} – ${money(b[1])}`}
            </button>
          ))}
        </div>
      )}
    </section>
  )
}

const chip = (on: boolean) => 'inline-flex h-9 shrink-0 items-center gap-1 rounded-full border px-3.5 text-sm font-medium transition ' +
  (on ? 'border-st-primary bg-st-primary text-st-on-primary' : 'border-st-border bg-st-card hover:border-st-primary')
