// Store home filters: category, colour, size and "in stock", every one multi-select.
// Picks inside one group widen (Red OR Blue); groups narrow each other (Red AND size M).
// All of it lives in the URL (?c=sarees,cotton&col=red,blue&sz=m,l&stock=1), so a filtered page
// can be shared, and it works with no JavaScript.

export type FilterFacts = { categoryIds: string[]; colors: Array<{ value: string; hex: string }>; sizes: string[]; inStock: boolean }
export type Picked = { c: string[]; col: string[]; sz: string[]; stock: boolean }
export type Option = { key: string; label: string; count: number; hex?: string }

const key = (s: string) => s.trim().toLowerCase().replace(/\s+/g, '-').replace(/,/g, '').slice(0, 40)
const list = (raw: string | undefined) => [...new Set((raw ?? '').split(',').map((x) => x.trim().toLowerCase()).filter(Boolean))].slice(0, 30)

export function parsePicked(sp: { c?: string; col?: string; sz?: string; stock?: string }): Picked {
  return { c: list(sp.c), col: list(sp.col), sz: list(sp.sz), stock: sp.stock === '1' }
}

export const pickedCount = (p: Picked) => p.c.length + p.col.length + p.sz.length + (p.stock ? 1 : 0)

/** Garment sizes in the order people expect, then numbers, then the rest A–Z. */
const SIZE_ORDER = ['xxs', 'xs', 's', 'm', 'l', 'xl', 'xxl', '2xl', 'xxxl', '3xl', '4xl', '5xl', '6xl', 'free-size', 'free']
function sizeRank(label: string) {
  const k = key(label)
  const i = SIZE_ORDER.indexOf(k)
  if (i >= 0) return [0, i, ''] as const
  const n = parseFloat(k)
  if (!Number.isNaN(n)) return [1, n, ''] as const
  return [2, 0, k] as const
}
const bySize = (a: Option, b: Option) => {
  const [ga, na, sa] = sizeRank(a.label), [gb, nb, sb] = sizeRank(b.label)
  return ga - gb || na - nb || sa.localeCompare(sb)
}

/** The colours and sizes this store's products actually have, with how many products have each. */
export function facets(items: FilterFacts[]) {
  const colors = new Map<string, Option>()
  const sizes = new Map<string, Option>()
  for (const it of items) {
    for (const c of new Map(it.colors.map((c) => [key(c.value), c])).values()) {
      const k = key(c.value)
      const o = colors.get(k) ?? { key: k, label: c.value.trim(), hex: c.hex, count: 0 }
      o.count++
      colors.set(k, o)
    }
    for (const s of new Set(it.sizes.map(key))) {
      const label = it.sizes.find((x) => key(x) === s)!.trim()
      const o = sizes.get(s) ?? { key: s, label, count: 0 }
      o.count++
      sizes.set(s, o)
    }
  }
  return {
    colors: [...colors.values()].sort((a, b) => b.count - a.count || a.label.localeCompare(b.label)).slice(0, 40),
    sizes: [...sizes.values()].sort(bySize).slice(0, 40),
    inStock: items.filter((i) => i.inStock).length,
  }
}

/** categoryIdOf: category slug → id (unknown slugs are ignored). */
export function applyFilters<T extends FilterFacts>(items: T[], p: Picked, categoryIdOf: (slug: string) => string | undefined): T[] {
  const cats = p.c.map(categoryIdOf).filter((x): x is string => !!x)
  return items.filter((it) =>
    (!cats.length || it.categoryIds.some((id) => cats.includes(id))) &&
    (!p.col.length || it.colors.some((c) => p.col.includes(key(c.value)))) &&
    (!p.sz.length || it.sizes.some((s) => p.sz.includes(key(s)))) &&
    (!p.stock || it.inStock))
}

/** URL of the store home with this selection (keeps search and sort). */
export function filterHref(p: Picked, keep: { q?: string; sort?: string }) {
  const u = new URLSearchParams()
  if (keep.q) u.set('q', keep.q)
  if (keep.sort) u.set('sort', keep.sort)
  if (p.c.length) u.set('c', p.c.join(','))
  if (p.col.length) u.set('col', p.col.join(','))
  if (p.sz.length) u.set('sz', p.sz.join(','))
  if (p.stock) u.set('stock', '1')
  const s = u.toString().replace(/%2C/g, ',')
  return s ? `/?${s}` : '/'
}

/** The same selection with one value switched on or off. */
export function toggled(p: Picked, group: 'c' | 'col' | 'sz', value: string): Picked {
  const cur = p[group]
  return { ...p, [group]: cur.includes(value) ? cur.filter((x) => x !== value) : [...cur, value] }
}
