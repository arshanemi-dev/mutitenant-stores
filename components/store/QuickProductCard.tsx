'use client'

import { useMemo, useRef, useState } from 'react'
import { Check, ChevronLeft, ChevronRight, ImageOff, Minus, Plus, ShoppingBag } from 'lucide-react'
import { cn } from '@/lib/shared/cn'
import { formatINR } from '@/lib/shared/money'
import { effectivePrice, indexNodes, isActivePath, leafNodes, nodePath, priceRange, type TreeNode } from '@/lib/shared/priceTree'
import type { QuickProduct } from '@/lib/server/repos/products'
import { useCart } from './Cart'
import { WishButton } from './Wishlist'

const WORDS = 20

/**
 * Theme 2 ("quick order") — a whole product in one card, no product page:
 * photos → title (1 line) → description (1 line, More details) → [colours | sizes] → [price | Add to cart → − qty +].
 */
export function QuickProductCard({ p, priceNote }: { p: QuickProduct; priceNote: string }) {
  const cart = useCart()
  const nodes = useMemo(() => { const { byId } = indexNodes(p.nodes); return p.nodes.filter((n) => isActivePath(n.id, byId)) }, [p.nodes])
  const { byId, children } = useMemo(() => indexNodes(nodes), [nodes])
  const leaves = useMemo(() => leafNodes(nodes), [nodes])
  const hasStock = (id: string) => leaves.some((l) => (l.stock ?? 0) > 0 && nodePath(l.id, byId).some((n) => n.id === id))
  const [path, setPath] = useState<string[]>(() => {
    const out: string[] = []
    let parent: string | null = null
    for (let d = 0; d < p.levels.length; d++) {
      const opts: TreeNode[] = children.get(parent) ?? []
      const pick: TreeNode | undefined = opts.find((o) => hasStock(o.id)) ?? opts[0]
      if (!pick) break
      out.push(pick.id); parent = pick.id
    }
    return out
  })
  const [more, setMore] = useState(false)
  const [shot, setShot] = useState(0)
  const strip = useRef<HTMLDivElement>(null)

  const choose = (depth: number, id: string) => {
    const next = [...path.slice(0, depth), id]
    let parent = id
    for (let d = depth + 1; d < p.levels.length; d++) {
      const opts = children.get(parent) ?? []
      const keep = opts.find((o) => byId.get(path[d])?.value === o.value && hasStock(o.id)) ?? opts.find((o) => hasStock(o.id)) ?? opts[0]
      if (!keep) break
      next.push(keep.id); parent = keep.id
    }
    setPath(next)
    if (depth === 0) { setShot(0); strip.current?.scrollTo({ left: 0 }) }
  }

  const simple = p.levels.length === 0
  const leaf = !simple && path.length === p.levels.length ? byId.get(path[path.length - 1]) : undefined
  const price = leaf ? effectivePrice(leaf.id, byId, p.basePricePaise).pricePaise : simple ? p.basePricePaise : priceRange(nodes, p.basePricePaise)[0]
  const stock = simple ? p.stock : leaf ? leaf.stock ?? 0 : 0
  const out = stock !== null && stock <= 0
  const nodeId = simple ? null : leaf?.id ?? null
  const inCart = !simple && !leaf ? 0 : cart.qtyOf(p.id, nodeId)
  const label = leaf ? nodePath(leaf.id, byId).map((n) => n.value).join(' / ') : null
  const gallery = !simple && path[0] ? path[0] : p.id
  const shots = p.images.filter((i) => i.galleryId === gallery).sort((a, b) => a.position - b.position)
  const photos = shots.length ? shots : p.images.filter((i) => i.galleryId === (children.get(null)?.[0]?.id ?? p.id))
  const off = p.mrpPaise && p.mrpPaise > price ? Math.round((1 - price / p.mrpPaise) * 100) : 0
  const words = p.descriptionText.split(' ').filter(Boolean)
  const short = words.length > WORDS ? `${words.slice(0, WORDS).join(' ')}…` : p.descriptionText

  const add = () => cart.add({ productId: p.id, nodeId, qty: 1, title: p.title, variant: label, image: photos[0]?.variants['400'] ?? null, pricePaise: price, slug: p.slug })
  const go = (i: number) => {
    const el = strip.current
    if (!el) return
    const n = Math.max(0, Math.min(photos.length - 1, i))
    el.scrollTo({ left: n * el.clientWidth, behavior: 'smooth' })
  }

  return (
    <article id={`p-${p.slug}`} className="group flex scroll-mt-24 flex-col overflow-hidden rounded-st-lg border border-st-border bg-st-card shadow-sm shadow-black/5">
      {/* 1. Photos */}
      {/* overflow-hidden + absolute strip: a tall or wide photo can never stretch the 4:5 frame, so every card lines up. */}
      <div className="relative aspect-[4/5] w-full overflow-hidden bg-st-surface">
        {photos.length ? (
          <div ref={strip} className="absolute inset-0 flex snap-x snap-mandatory overflow-x-auto no-scrollbar" onScroll={(e) => setShot(Math.round(e.currentTarget.scrollLeft / Math.max(1, e.currentTarget.clientWidth)))}>
            {photos.map((img, i) => (
              <img key={img.id} src={img.variants['1000'] ?? img.variants['400']} alt={img.alt ?? p.title} loading={i ? 'lazy' : undefined} className="block h-full w-full min-w-full shrink-0 snap-center object-cover object-top" draggable={false} />
            ))}
          </div>
        ) : <span className="grid size-full place-items-center text-st-muted"><ImageOff className="size-7" /></span>}
        {off >= 5 && <span className="absolute left-3 top-3 rounded-st bg-st-accent px-2 py-0.5 text-xs font-bold text-st-on-accent">{off}% off</span>}
        <WishButton productId={p.id} title={p.title} className="absolute right-3 top-3 z-10" />
        {photos.length > 1 && (
          <>
            <button type="button" onClick={() => go(shot - 1)} disabled={shot === 0} aria-label="Previous photo" className="absolute left-2 top-1/2 hidden size-9 -translate-y-1/2 place-items-center rounded-full bg-white/90 text-zinc-800 shadow-md transition hover:bg-white disabled:opacity-0 sm:grid sm:opacity-0 sm:group-hover:opacity-100"><ChevronLeft className="size-5" /></button>
            <button type="button" onClick={() => go(shot + 1)} disabled={shot >= photos.length - 1} aria-label="Next photo" className="absolute right-2 top-1/2 hidden size-9 -translate-y-1/2 place-items-center rounded-full bg-white/90 text-zinc-800 shadow-md transition hover:bg-white disabled:opacity-0 sm:grid sm:opacity-0 sm:group-hover:opacity-100"><ChevronRight className="size-5" /></button>
            <div className="absolute inset-x-0 bottom-3 flex justify-center gap-1.5" aria-hidden>
              {photos.map((img, i) => <span key={img.id} className={cn('h-1.5 rounded-full bg-white shadow transition-all', i === shot ? 'w-5' : 'w-1.5 opacity-60')} />)}
            </div>
          </>
        )}
      </div>

      <div className="flex flex-1 flex-col gap-2.5 p-3 sm:p-4">
        {/* Title (1 line), description (1 line) with "More details" at its end */}
        <div>
          <h3 className="truncate text-base font-semibold leading-snug sm:text-lg" title={p.title}>{p.title}</h3>
          {!more ? (
            <p className="mt-0.5 flex items-baseline gap-1 text-sm text-st-muted">
              {short && <span className="min-w-0 truncate">{short}</span>}
              <button type="button" onClick={() => setMore(true)} className="shrink-0 font-medium text-st-primary hover:underline" aria-expanded={false}>More details</button>
            </p>
          ) : (
            <div className="mt-1 animate-fade-in space-y-2">
              {p.descriptionHtml && <div className="prose-desc text-sm leading-relaxed text-st-muted" dangerouslySetInnerHTML={{ __html: p.descriptionHtml }} />}
              <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-st border border-st-border bg-st-border text-xs">
                {[['SKU', leaf?.sku ?? p.sku], ['HSN', p.hsn ?? '—'], ['GST', `${p.gstRate}%`], ['Min. order', `${p.minOrderQty} ${p.unit}`]].map(([k, v]) => (
                  <div key={k} className="bg-st-card px-3 py-1.5"><dt className="text-st-muted">{k}</dt><dd className="font-medium">{v}</dd></div>
                ))}
              </dl>
              <button type="button" onClick={() => setMore(false)} className="text-sm font-medium text-st-primary hover:underline" aria-expanded>Less</button>
            </div>
          )}
        </div>

        {/* One row: colours on the left, sizes on the right */}
        <div className="flex items-start justify-between gap-3">
        {p.levels.map((lvl, d) => {
          if (d === p.levels.length - 1 && p.levels.length > 1) return null
          const opts = children.get(d === 0 ? null : path[d - 1]) ?? []
          if (!opts.length) return null
          const selected = byId.get(path[d])
          const isLast = d === p.levels.length - 1
          return (
            <div key={d} className="min-w-0 flex-1">
              <p className="mb-1 truncate text-xs font-semibold uppercase tracking-wide text-st-muted">{lvl.name}{selected ? <span className="ml-1.5 normal-case tracking-normal text-st-text">{selected.value}</span> : null}</p>
              <div className="flex flex-wrap gap-1" role="radiogroup" aria-label={lvl.name}>
                {opts.map((o) => {
                  const on = path[d] === o.id
                  const none = !hasStock(o.id)
                  const qtyHere = isLast ? cart.qtyOf(p.id, o.id) : 0
                  if (lvl.kind === 'color' && o.colorHex) return (
                    <button key={o.id} type="button" role="radio" aria-checked={on} title={o.value} aria-label={`${o.value}${none ? ' (out of stock)' : ''}`} onClick={() => choose(d, o.id)}
                      className={cn('relative grid size-9 place-items-center rounded-full border-2 transition', on ? 'border-st-primary' : 'border-transparent hover:border-st-border')}>
                      <span className={cn('size-6 rounded-full ring-1 ring-black/10', none && 'opacity-40')} style={{ background: o.colorHex }} />
                      {on && <Check className="absolute size-3.5 text-white mix-blend-difference" strokeWidth={3} />}
                      {none && <span className="absolute h-0.5 w-7 rotate-45 rounded bg-st-muted" />}
                    </button>
                  )
                  const oPrice = isLast ? effectivePrice(o.id, byId, p.basePricePaise).pricePaise : null
                  return (
                    <button key={o.id} type="button" role="radio" aria-checked={on} onClick={() => choose(d, o.id)} disabled={isLast && none}
                      className={cn('relative min-w-[3.5rem] rounded-st border px-3 py-1.5 text-center text-sm font-medium transition disabled:cursor-not-allowed disabled:opacity-40',
                        on ? 'border-st-primary bg-st-primary text-st-on-primary' : 'border-st-border bg-st-bg hover:border-st-text')}>
                      <span className={cn(isLast && none && 'line-through')}>{o.value}</span>
                      {oPrice !== null && <span className={cn('block text-[11px] font-normal tabular-nums', on ? 'opacity-90' : 'text-st-muted')}>{formatINR(oPrice, { decimals: false })}</span>}
                      {qtyHere > 0 && <span className="absolute -right-1.5 -top-1.5 grid min-w-5 place-items-center rounded-full bg-st-accent px-1 text-[10px] font-bold leading-5 text-st-on-accent">{qtyHere}</span>}
                    </button>
                  )
                })}
              </div>
            </div>
          )
        })}

        {/* Sizes: just the size; picking one changes the price below */}
        {p.levels.map((lvl, d) => {
          if (p.levels.length < 2 || d !== p.levels.length - 1) return null
          const opts = children.get(d === 0 ? null : path[d - 1]) ?? []
          if (!opts.length) return null
          const selected = byId.get(path[d])
          const isLast = d === p.levels.length - 1
          return (
            <div key={d} className="max-w-[55%] shrink-0 text-right">
              <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-st-muted">{lvl.name}{selected ? <span className="ml-1.5 normal-case tracking-normal text-st-text">{selected.value}</span> : null}</p>
              <div className="flex flex-wrap justify-end gap-1.5" role="radiogroup" aria-label={lvl.name}>
                {opts.map((o) => {
                  const on = path[d] === o.id
                  const none = !hasStock(o.id)
                  const qtyHere = isLast ? cart.qtyOf(p.id, o.id) : 0
                  if (lvl.kind === 'color' && o.colorHex) return (
                    <button key={o.id} type="button" role="radio" aria-checked={on} title={o.value} aria-label={`${o.value}${none ? ' (out of stock)' : ''}`} onClick={() => choose(d, o.id)}
                      className={cn('relative grid size-9 place-items-center rounded-full border-2 transition', on ? 'border-st-primary' : 'border-transparent hover:border-st-border')}>
                      <span className={cn('size-6 rounded-full ring-1 ring-black/10', none && 'opacity-40')} style={{ background: o.colorHex }} />
                      {on && <Check className="absolute size-3.5 text-white mix-blend-difference" strokeWidth={3} />}
                      {none && <span className="absolute h-0.5 w-7 rotate-45 rounded bg-st-muted" />}
                    </button>
                  )
                  return (
                    <button key={o.id} type="button" role="radio" aria-checked={on} onClick={() => choose(d, o.id)} disabled={isLast && none}
                      className={cn('relative h-9 min-w-9 rounded-st border px-2 text-center text-sm font-medium transition disabled:cursor-not-allowed disabled:opacity-40',
                        on ? 'border-st-primary bg-st-primary text-st-on-primary' : 'border-st-border bg-st-bg hover:border-st-text')}>
                      <span className={cn(isLast && none && 'line-through')}>{o.value}</span>
                      {qtyHere > 0 && <span className="absolute -right-1.5 -top-1.5 grid min-w-5 place-items-center rounded-full bg-st-accent px-1 text-[10px] font-bold leading-5 text-st-on-accent">{qtyHere}</span>}
                    </button>
                  )
                })}
              </div>
            </div>
          )
        })}
        </div>

        {/* Bottom row: price on the left (changes with the size picked), Add to cart on the right */}
        <div className="mt-auto flex items-center justify-between gap-3 border-t border-st-border pt-2.5">
          <div className="min-w-0">
            <div className="flex flex-wrap items-baseline gap-x-1.5">
              <span className="text-xl font-bold tabular-nums sm:text-2xl">{formatINR(price, { decimals: false })}</span>
              {off >= 5 && <span className="text-xs text-st-muted line-through tabular-nums">{formatINR(p.mrpPaise!, { decimals: false })}</span>}
            </div>
            <p className="truncate text-[11px] text-st-muted">
              {stock !== null && <span className={cn('font-medium', out ? 'text-rose-600' : stock <= 5 ? 'text-amber-600' : 'text-emerald-600')}>{out ? 'Out of stock' : stock <= 5 ? `Only ${stock} left` : 'In stock'}</span>}
              {priceNote && <>{stock !== null && ' · '}{priceNote}</>}
            </p>
          </div>
          {inCart > 0 ? (
            <div className="flex h-11 shrink-0 items-center overflow-hidden rounded-st bg-st-primary text-st-on-primary shadow-md shadow-st-primary/20" role="group" aria-label={`${p.title} in cart`}>
              <button type="button" onClick={() => cart.setQty(p.id, nodeId, inCart - 1)} className="grid h-full w-10 place-items-center transition hover:bg-black/10" aria-label="One less"><Minus className="size-4" /></button>
              <span className="min-w-8 text-center font-semibold tabular-nums" aria-live="polite">{inCart}</span>
              <button type="button" onClick={() => cart.setQty(p.id, nodeId, inCart + 1)} className="grid h-full w-10 place-items-center transition hover:bg-black/10" aria-label="One more"><Plus className="size-4" /></button>
            </div>
          ) : (
            <button type="button" onClick={add} disabled={out || (!simple && !leaf)}
              className="flex h-11 shrink-0 items-center justify-center gap-2 rounded-st bg-st-primary px-4 text-sm font-semibold text-st-on-primary shadow-md shadow-st-primary/20 transition hover:brightness-110 disabled:bg-st-border disabled:text-st-muted disabled:shadow-none">
              <ShoppingBag className="size-4" /> {out ? 'Sold out' : 'Add to cart'}
            </button>
          )}
        </div>
      </div>
    </article>
  )
}
