// Store home filters. Every group is multi-select: Category, then each option level the products
// use (Colour, Size, and any other level the seller named, e.g. Fabric), plus price and stock.
// Picks inside one group widen (Red OR Blue); groups narrow each other (Red AND size M).
// The selection lives in the URL (?c=sarees&col=red,blue&sz=m&f_fabric=silk&stock=1&pmin=500),
// so a filtered page can be shared and works without JavaScript.

import { leafNodes, priceRange, type TreeNode } from './priceTree'
import { slugify } from './text'

export type LevelKind = 'color' | 'size' | 'other'
/** One product's facts, small enough to send to the browser for live counts. */
export type Fact = { o: Record<string, string[]>; s: boolean; p: [number, number] }
export type FilterOption = { key: string; label: string; hex?: string }
export type FilterGroup = { key: string; label: string; kind: 'category' | LevelKind; options: FilterOption[] }
export type Picked = { o: Record<string, string[]>; stock: boolean; pmin: number | null; pmax: number | null }
/** What a product contributes to the groups: values with their labels (and swatch colour). */
export type ProductOptions = Array<{ key: string; label: string; kind: LevelKind; values: FilterOption[] }>

export const valueKey = (s: string) => slugify(s, 40) || s.trim().toLowerCase().slice(0, 40)
const GROUP_KEY = /^(c|col|sz|f_[a-z0-9-]{1,30})$/

export const emptyPicked = (): Picked => ({ o: {}, stock: false, pmin: null, pmax: null })

/** The option levels of one product, as filter groups (inactive options left out). */
export function productOptions(levels: Array<{ depth: number; name: string; kind: string }>, nodes: TreeNode[]): ProductOptions {
  const out: ProductOptions = []
  for (const l of levels) {
    const at = nodes.filter((n) => n.depth === l.depth && n.isActive && n.value.trim())
    if (!at.length) continue
    const kind: LevelKind = l.kind === 'color' || (l.kind !== 'size' && at.some((n) => n.colorHex)) ? 'color' : l.kind === 'size' ? 'size' : 'other'
    const key = kind === 'color' ? 'col' : kind === 'size' ? 'sz' : `f_${slugify(l.name, 30) || 'option'}`
    const label = kind === 'color' ? 'Colour' : kind === 'size' ? 'Size' : l.name.trim() || 'Option'
    const values = new Map<string, FilterOption>()
    for (const n of at) {
      const k = valueKey(n.value)
      if (!values.has(k)) values.set(k, { key: k, label: n.value.trim(), ...(n.colorHex ? { hex: n.colorHex } : {}) })
    }
    const same = out.find((g) => g.key === key)
    if (same) { for (const v of values.values()) if (!same.values.some((x) => x.key === v.key)) same.values.push(v) } else out.push({ key, label, kind, values: [...values.values()] })
  }
  return out
}

export function productFact(o: { categorySlugs: string[]; options: ProductOptions; nodes: TreeNode[]; basePricePaise: number; stock?: number | null }): Fact {
  const facts: Record<string, string[]> = {}
  if (o.categorySlugs.length) facts.c = o.categorySlugs
  for (const g of o.options) facts[g.key] = g.values.map((v) => v.key)
  const s = o.nodes.length === 0 ? o.stock == null || o.stock > 0 : leafNodes(o.nodes).some((n) => n.isActive && (n.stock ?? 0) > 0)
  return { o: facts, s, p: priceRange(o.nodes, o.basePricePaise) }
}

/** Garment sizes in the order people expect, then numbers, then the rest A–Z. */
const SIZE_ORDER = ['xxs', 'xs', 's', 'm', 'l', 'xl', 'xxl', '2xl', 'xxxl', '3xl', '4xl', '5xl', '6xl', 'free-size', 'free']
function rank(label: string): [number, number, string] {
  const k = valueKey(label)
  const i = SIZE_ORDER.indexOf(k)
  if (i >= 0) return [0, i, '']
  const n = parseFloat(k)
  return Number.isNaN(n) ? [2, 0, k] : [1, n, '']
}
const naturalOrder = (a: FilterOption, b: FilterOption) => {
  const [ga, na, sa] = rank(a.label), [gb, nb, sb] = rank(b.label)
  return ga - gb || na - nb || sa.localeCompare(sb)
}

/** All groups the store's products use, in a steady order: Category, Colour, Size, then other levels. */
export function buildGroups(categories: Array<{ slug: string; name: string }>, products: ProductOptions[]): FilterGroup[] {
  const groups = new Map<string, FilterGroup & { uses: Map<string, number> }>()
  for (const opts of products) {
    for (const g of opts) {
      const cur = groups.get(g.key) ?? { key: g.key, label: g.label, kind: g.kind, options: [] as FilterOption[], uses: new Map<string, number>() }
      for (const v of g.values) {
        if (!cur.options.some((x) => x.key === v.key)) cur.options.push(v)
        cur.uses.set(v.key, (cur.uses.get(v.key) ?? 0) + 1)
      }
      groups.set(g.key, cur)
    }
  }
  const levelGroups = [...groups.values()].map(({ uses, ...g }) => ({
    ...g,
    options: (g.kind === 'color'
      ? g.options.sort((a, b) => (uses.get(b.key) ?? 0) - (uses.get(a.key) ?? 0) || a.label.localeCompare(b.label))
      : g.options.sort(naturalOrder)).slice(0, 60),
  }))
  const order = (g: FilterGroup) => (g.kind === 'color' ? 0 : g.kind === 'size' ? 1 : 2)
  levelGroups.sort((a, b) => order(a) - order(b) || a.label.localeCompare(b.label))
  const cat: FilterGroup[] = categories.length ? [{ key: 'c', label: 'Category', kind: 'category', options: categories.map((c) => ({ key: c.slug, label: c.name })) }] : []
  return [...cat, ...levelGroups]
}

const list = (raw: unknown) => [...new Set(String(Array.isArray(raw) ? raw.join(',') : raw ?? '').split(',').map((x) => x.trim().toLowerCase()).filter(Boolean))].slice(0, 40)
const rupees = (raw: unknown) => { const n = Number(raw); return raw != null && raw !== '' && Number.isFinite(n) && n >= 0 ? Math.round(n) : null }

/** Reads the selection from the URL. Unknown groups and values are dropped. */
export function parsePicked(sp: Record<string, unknown>, groups: FilterGroup[]): Picked {
  const p = emptyPicked()
  for (const g of groups) {
    if (!GROUP_KEY.test(g.key)) continue
    const known = new Set(g.options.map((o) => o.key))
    const vals = list(sp[g.key]).filter((v) => known.has(v))
    if (vals.length) p.o[g.key] = vals
  }
  p.stock = sp.stock === '1'
  p.pmin = rupees(sp.pmin)
  p.pmax = rupees(sp.pmax)
  if (p.pmin != null && p.pmax != null && p.pmin > p.pmax) [p.pmin, p.pmax] = [p.pmax, p.pmin]
  return p
}

export const pickedCount = (p: Picked) =>
  Object.values(p.o).reduce((n, v) => n + v.length, 0) + (p.stock ? 1 : 0) + (p.pmin != null || p.pmax != null ? 1 : 0)

/** Does a product match? `skip` leaves one group out (to count what picking in that group would give). */
export function matches(f: Fact, p: Picked, skip?: string) {
  for (const [k, vals] of Object.entries(p.o)) {
    if (k === skip || !vals.length) continue
    if (!(f.o[k] ?? []).some((v) => vals.includes(v))) return false
  }
  if (p.stock && skip !== 'stock' && !f.s) return false
  if (skip !== 'price') {
    if (p.pmin != null && f.p[1] < p.pmin * 100) return false
    if (p.pmax != null && f.p[0] > p.pmax * 100) return false
  }
  return true
}

/** How many products each option of a group would show, given the other groups' picks. */
export function optionCounts(facts: Fact[], p: Picked, group: string) {
  const counts = new Map<string, number>()
  for (const f of facts) {
    if (!matches(f, p, group)) continue
    for (const v of f.o[group] ?? []) counts.set(v, (counts.get(v) ?? 0) + 1)
  }
  return counts
}

/** URL of the store home with this selection (keeps search and sort). */
export function filterHref(p: Picked, keep: { q?: string; sort?: string }) {
  const u = new URLSearchParams()
  if (keep.q) u.set('q', keep.q)
  if (keep.sort) u.set('sort', keep.sort)
  for (const [k, vals] of Object.entries(p.o).sort(([a], [b]) => (a === 'c' ? -1 : b === 'c' ? 1 : a.localeCompare(b)))) if (vals.length) u.set(k, vals.join(','))
  if (p.stock) u.set('stock', '1')
  if (p.pmin != null) u.set('pmin', String(p.pmin))
  if (p.pmax != null) u.set('pmax', String(p.pmax))
  const s = u.toString().replace(/%2C/g, ',')
  return s ? `/?${s}` : '/'
}

/** The same selection with one value switched on or off. */
export function toggled(p: Picked, group: string, value: string): Picked {
  const cur = p.o[group] ?? []
  return { ...p, o: { ...p.o, [group]: cur.includes(value) ? cur.filter((x) => x !== value) : [...cur, value] } }
}

/** Sort orders, chosen in the Filters panel ('' = the store's own order, newest first). */
export const SORTS = [
  { value: '', label: 'Newest first' },
  { value: 'oldest', label: 'Oldest first' },
  { value: 'price_asc', label: 'Price: low to high' },
  { value: 'price_desc', label: 'Price: high to low' },
  { value: 'name', label: 'Name: A to Z' },
] as const
export type SortValue = (typeof SORTS)[number]['value']
export const parseSort = (raw: unknown): SortValue => (SORTS.some((s) => s.value === raw) ? (raw as SortValue) : '')
