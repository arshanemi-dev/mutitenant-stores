'use client'

import { useMemo, useState } from 'react'
import { useRouter } from 'next/navigation'
import { Check, ImageOff, Minus, Plus, ShoppingBag, Zap } from 'lucide-react'
import { cn } from '@/lib/shared/cn'
import { formatINR } from '@/lib/shared/money'
import { effectivePrice, indexNodes, isActivePath, leafNodes, nodePath, priceRange, type TreeNode } from '@/lib/shared/priceTree'
import { useCart } from '@/components/store/Cart'
import { useToast } from '@/components/ui/Toast'

type Product = { id: string; slug: string; title: string; sku: string; descriptionHtml: string; basePricePaise: number; mrpPaise: number | null; gstRate: number; hsn: string | null; unit: string; minOrderQty: number }
type Img = { id: string; galleryId: string; position: number; variants: Record<string, string>; alt: string | null }

export function ProductView({ product: p, levels, nodes: all, images, priceNote }: { product: Product; levels: Array<{ name: string; kind: string }>; nodes: TreeNode[]; images: Img[]; priceNote: string }) {
  const router = useRouter()
  const toast = useToast()
  const cart = useCart()
  const nodes = useMemo(() => { const { byId } = indexNodes(all); return all.filter((n) => isActivePath(n.id, byId)) }, [all])
  const { byId, children } = useMemo(() => indexNodes(nodes), [nodes])
  const leaves = useMemo(() => leafNodes(nodes), [nodes])
  const hasStock = (id: string) => leaves.some((l) => (l.stock ?? 0) > 0 && nodePath(l.id, byId).some((n) => n.id === id))

  // Start on the first colour that has stock, then its first size with stock.
  const [path, setPath] = useState<string[]>(() => {
    const out: string[] = []
    let parent: string | null = null
    for (let d = 0; d < levels.length; d++) {
      const opts: TreeNode[] = children.get(parent) ?? []
      const pick: TreeNode | undefined = opts.find((o) => hasStock(o.id)) ?? opts[0]
      if (!pick) break
      out.push(pick.id); parent = pick.id
    }
    return out
  })
  const [qty, setQty] = useState(p.minOrderQty)
  const [shot, setShot] = useState(0)

  const choose = (depth: number, id: string) => {
    const next = [...path.slice(0, depth), id]
    let parent = id
    for (let d = depth + 1; d < levels.length; d++) {
      const opts = children.get(parent) ?? []
      const keep = opts.find((o) => byId.get(path[d])?.value === o.value && hasStock(o.id)) ?? opts.find((o) => hasStock(o.id)) ?? opts[0]
      if (!keep) break
      next.push(keep.id); parent = keep.id
    }
    setPath(next)
    if (depth === 0) setShot(0)
  }

  const leaf = levels.length && path.length === levels.length ? byId.get(path[path.length - 1]) : undefined
  const price = leaf ? effectivePrice(leaf.id, byId, p.basePricePaise).pricePaise : levels.length ? priceRange(nodes, p.basePricePaise)[0] : p.basePricePaise
  const stock = levels.length ? leaf?.stock ?? 0 : null
  const gallery = levels.length && path[0] ? path[0] : p.id
  const shots = images.filter((i) => i.galleryId === gallery).sort((a, b) => a.position - b.position)
  const fallback = shots.length ? shots : images.filter((i) => i.galleryId === (children.get(null)?.[0]?.id ?? p.id))
  const main = fallback[Math.min(shot, fallback.length - 1)]
  const off = p.mrpPaise && p.mrpPaise > price ? Math.round((1 - price / p.mrpPaise) * 100) : 0
  const label = leaf ? nodePath(leaf.id, byId).map((n) => n.value).join(' / ') : null
  const blocked = levels.length > 0 && (!leaf || (stock ?? 0) <= 0)

  function add(go: boolean) {
    if (blocked) return
    if (stock !== null && qty > stock) { toast.error(`Only ${stock} left`, 'Lower the quantity to continue.'); return }
    cart.add({ productId: p.id, nodeId: leaf?.id ?? null, qty, title: p.title, variant: label, image: main?.variants['400'] ?? null, pricePaise: price, slug: p.slug })
    if (go) router.push('/cart')
    else toast.success('Added to cart', `${qty} × ${p.title}${label ? ` (${label})` : ''}`)
  }

  return (
    <div className="grid gap-8 lg:grid-cols-2 lg:gap-12">
      {/* Gallery */}
      <div className="lg:sticky lg:top-24 lg:h-fit">
        <div className="relative aspect-[4/5] overflow-hidden rounded-st-lg border border-st-border bg-st-surface">
          {main ? <img key={main.id} src={main.variants['2000'] ?? main.variants['1000']} alt={main.alt ?? p.title} className="size-full animate-fade-in object-cover" /> : <span className="grid size-full place-items-center text-st-muted"><ImageOff className="size-8" /></span>}
          {off >= 5 && <span className="absolute left-3 top-3 rounded-st bg-st-accent px-2.5 py-1 text-sm font-bold text-st-on-accent">{off}% off</span>}
        </div>
        {fallback.length > 1 && (
          <div className="mt-3 flex gap-2 overflow-x-auto no-scrollbar" role="tablist" aria-label="Photos">
            {fallback.map((img, i) => (
              <button key={img.id} role="tab" aria-selected={i === shot} onClick={() => setShot(i)}
                className={cn('size-16 shrink-0 overflow-hidden rounded-st border-2 transition sm:size-20', i === shot ? 'border-st-primary' : 'border-transparent opacity-70 hover:opacity-100')}>
                <img src={img.variants['400']} alt="" className="size-full object-cover" />
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Details */}
      <div className="pb-28 lg:pb-0">
        <h1 className="text-2xl font-bold leading-tight tracking-tight sm:text-3xl">{p.title}</h1>
        <p className="mt-1 font-mono text-xs text-st-muted">SKU {leaf?.sku ?? p.sku}</p>
        <div className="mt-5 flex flex-wrap items-baseline gap-x-3 gap-y-1">
          <span className="text-3xl font-bold tabular-nums">{formatINR(price)}</span>
          {priceNote && <span className="text-sm text-st-muted">{priceNote}</span>}
          {off >= 5 && <span className="text-base text-st-muted line-through tabular-nums">{formatINR(p.mrpPaise!)}</span>}
          {p.unit !== 'pcs' && <span className="text-sm text-st-muted">per {p.unit}</span>}
        </div>

        {levels.map((lvl, d) => {
          const parent = d === 0 ? null : path[d - 1]
          const opts = children.get(parent ?? null) ?? []
          if (!opts.length) return null
          const selected = byId.get(path[d])
          return (
            <div key={d} className="mt-7">
              <p className="mb-2.5 text-sm font-semibold">{lvl.name}: <span className="font-normal text-st-muted">{selected?.value}</span></p>
              <div className="flex flex-wrap gap-2" role="radiogroup" aria-label={lvl.name}>
                {opts.map((o) => {
                  const on = path[d] === o.id
                  const out = !hasStock(o.id)
                  const isLeaf = d === levels.length - 1
                  const oPrice = isLeaf ? effectivePrice(o.id, byId, p.basePricePaise).pricePaise : null
                  if (lvl.kind === 'color' && o.colorHex) return (
                    <button key={o.id} role="radio" aria-checked={on} aria-label={`${o.value}${out ? ' (out of stock)' : ''}`} title={o.value} onClick={() => choose(d, o.id)}
                      className={cn('relative grid size-11 place-items-center rounded-full border-2 transition', on ? 'border-st-primary' : 'border-transparent hover:border-st-border')}>
                      <span className={cn('size-8 rounded-full ring-1 ring-black/10', out && 'opacity-40')} style={{ background: o.colorHex }} />
                      {on && <Check className="absolute size-4 text-white mix-blend-difference" strokeWidth={3} />}
                      {out && <span className="absolute h-0.5 w-9 rotate-45 rounded bg-st-muted" />}
                    </button>
                  )
                  return (
                    <button key={o.id} role="radio" aria-checked={on} onClick={() => choose(d, o.id)} disabled={isLeaf && out}
                      className={cn('min-w-14 rounded-st border px-3.5 py-2 text-sm font-medium transition disabled:cursor-not-allowed disabled:opacity-40 disabled:line-through',
                        on ? 'border-st-primary bg-st-primary text-st-on-primary' : 'border-st-border bg-st-card hover:border-st-text')}>
                      {o.value}
                      {oPrice !== null && oPrice !== price && <span className={cn('block text-[11px] font-normal tabular-nums', on ? 'opacity-90' : 'text-st-muted')}>{formatINR(oPrice, { decimals: false })}</span>}
                    </button>
                  )
                })}
              </div>
            </div>
          )
        })}

        <div className="mt-7">
          <p className="mb-2.5 text-sm font-semibold">Quantity {p.minOrderQty > 1 && <span className="font-normal text-st-muted">· minimum {p.minOrderQty} {p.unit}</span>}</p>
          <div className="flex items-center gap-4">
            <Stepper value={qty} min={1} max={stock ?? 100000} onChange={setQty} />
            {stock !== null && <span className={cn('text-sm font-medium', stock <= 0 ? 'text-rose-600' : stock <= 5 ? 'text-amber-600' : 'text-emerald-600')}>{stock <= 0 ? 'Out of stock' : stock <= 5 ? `Only ${stock} left` : 'In stock'}</span>}
          </div>
        </div>

        <div className="mt-8 hidden gap-3 sm:flex">
          <button onClick={() => add(false)} disabled={blocked} className="flex h-12 flex-1 items-center justify-center gap-2 rounded-st border-2 border-st-primary text-[15px] font-semibold text-st-primary transition hover:bg-st-primary/5 disabled:opacity-40"><ShoppingBag className="size-5" /> Add to cart</button>
          <button onClick={() => add(true)} disabled={blocked} className="flex h-12 flex-1 items-center justify-center gap-2 rounded-st bg-st-primary text-[15px] font-semibold text-st-on-primary shadow-lg shadow-st-primary/25 transition hover:brightness-110 disabled:opacity-40"><Zap className="size-5" /> Buy now</button>
        </div>
        <p className="mt-3 hidden text-sm text-st-muted sm:block">Total {formatINR(price * qty)} {priceNote}</p>

        {p.descriptionHtml && (
          <section className="mt-10 border-t border-st-border pt-8">
            <h2 className="mb-3 text-lg font-bold">Details</h2>
            <div className="prose-desc text-[15px] leading-relaxed text-st-muted" dangerouslySetInnerHTML={{ __html: p.descriptionHtml }} />
          </section>
        )}
        <dl className="mt-8 grid grid-cols-2 gap-px overflow-hidden rounded-st-lg border border-st-border bg-st-border text-sm">
          {[['GST', `${p.gstRate}%`], ['HSN', p.hsn ?? '—'], ['Unit', p.unit], ['Min. order', `${p.minOrderQty} ${p.unit}`]].map(([k, v]) => (
            <div key={k} className="bg-st-card px-4 py-3"><dt className="text-xs text-st-muted">{k}</dt><dd className="mt-0.5 font-medium">{v}</dd></div>
          ))}
        </dl>
      </div>

      {/* Sticky bar on phones */}
      <div className="fixed inset-x-0 bottom-0 z-30 flex items-center gap-3 border-t border-st-border bg-st-surface/95 px-4 py-3 backdrop-blur sm:hidden">
        <div className="min-w-0 flex-1"><p className="text-lg font-bold tabular-nums">{formatINR(price * qty, { decimals: false })}</p><p className="truncate text-xs text-st-muted">{qty} × {label ?? p.title}</p></div>
        <button onClick={() => add(false)} disabled={blocked} className="grid size-12 place-items-center rounded-st border-2 border-st-primary text-st-primary disabled:opacity-40" aria-label="Add to cart"><ShoppingBag className="size-5" /></button>
        <button onClick={() => add(true)} disabled={blocked} className="h-12 rounded-st bg-st-primary px-5 font-semibold text-st-on-primary disabled:opacity-40">Buy now</button>
      </div>
    </div>
  )
}

export function Stepper({ value, min, max, onChange, size = 'md' }: { value: number; min: number; max: number; onChange: (v: number) => void; size?: 'sm' | 'md' }) {
  const h = size === 'sm' ? 'h-9' : 'h-11'
  return (
    <div className={cn('inline-flex items-center rounded-st border border-st-border bg-st-card', h)}>
      <button type="button" onClick={() => onChange(Math.max(min, value - 1))} disabled={value <= min} className={cn('grid place-items-center text-st-muted hover:text-st-text disabled:opacity-30', size === 'sm' ? 'w-8' : 'w-11')} aria-label="Less"><Minus className="size-4" /></button>
      <input value={value} inputMode="numeric" aria-label="Quantity" onChange={(e) => { const n = Math.trunc(Number(e.target.value.replace(/\D/g, '')) || min); onChange(Math.max(min, Math.min(Math.max(min, max), n))) }}
        className={cn('w-12 bg-transparent text-center font-semibold tabular-nums outline-none', size === 'sm' && 'w-10 text-sm')} />
      <button type="button" onClick={() => onChange(Math.min(Math.max(min, max), value + 1))} disabled={value >= max} className={cn('grid place-items-center text-st-muted hover:text-st-text disabled:opacity-30', size === 'sm' ? 'w-8' : 'w-11')} aria-label="More"><Plus className="size-4" /></button>
    </div>
  )
}
