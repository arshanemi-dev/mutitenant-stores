import { describe, expect, it } from 'vitest'
import { buildGroups, filterHref, matches, optionCounts, parsePicked, productFact, productOptions, toggled, type Fact } from '@/lib/shared/storeFilters'
import type { TreeNode } from '@/lib/shared/priceTree'

const node = (id: string, parentId: string | null, depth: number, value: string, extra: Partial<TreeNode> = {}): TreeNode =>
  ({ id, parentId, depth, value, pricePaise: null, isActive: true, position: 0, stock: 5, ...extra })
const levels = [{ depth: 1, name: 'Color', kind: 'color' }, { depth: 2, name: 'Size', kind: 'size' }, { depth: 3, name: 'Fabric', kind: 'other' }]
const nodes = [
  node('r', null, 1, 'Red', { colorHex: '#f00' }), node('b', null, 1, 'Blue', { colorHex: '#00f' }),
  node('rm', 'r', 2, 'M'), node('rxl', 'r', 2, 'XL'), node('bs', 'b', 2, 'S', { isActive: false }),
  node('rm-silk', 'rm', 3, 'Pure Silk', { pricePaise: 120000 }), node('rxl-cot', 'rxl', 3, 'Cotton', { pricePaise: 80000, stock: 0 }),
]

describe('store filters', () => {
  it('turns every option level into a filter group (inactive options left out)', () => {
    const opts = productOptions(levels, nodes)
    expect(opts.map((g) => [g.key, g.values.map((v) => v.key)])).toEqual([['col', ['red', 'blue']], ['sz', ['m', 'xl']], ['f_fabric', ['pure-silk', 'cotton']]])
    const fact = productFact({ categorySlugs: ['sarees'], options: opts, nodes, basePricePaise: 100000 })
    expect(fact).toEqual({ o: { c: ['sarees'], col: ['red', 'blue'], sz: ['m', 'xl'], f_fabric: ['pure-silk', 'cotton'] }, s: true, p: [80000, 120000] })
  })

  const facts: Fact[] = [
    { o: { c: ['sarees'], col: ['red', 'blue'], sz: ['m', 'l'] }, s: true, p: [50000, 90000] },
    { o: { c: ['cotton'], col: ['blue'], sz: ['xl', 's'] }, s: false, p: [150000, 150000] },
    { o: { col: ['red'], f_fabric: ['silk'] }, s: true, p: [30000, 30000] },
  ]
  const groups = buildGroups([{ slug: 'sarees', name: 'Sarees' }, { slug: 'cotton', name: 'Cotton' }], [
    [{ key: 'col', label: 'Colour', kind: 'color', values: [{ key: 'red', label: 'Red', hex: '#f00' }, { key: 'blue', label: 'Blue', hex: '#00f' }] }, { key: 'sz', label: 'Size', kind: 'size', values: [{ key: 'xl', label: 'XL' }, { key: 's', label: 'S' }, { key: 'm', label: 'M' }, { key: 'l', label: 'L' }] }],
    [{ key: 'f_fabric', label: 'Fabric', kind: 'other', values: [{ key: 'silk', label: 'Silk' }] }],
  ])
  const ids = (sp: Record<string, string>) => { const p = parsePicked(sp, groups); return facts.map((f, i) => (matches(f, p) ? i : -1)).filter((i) => i >= 0) }

  it('orders groups Category, Colour, Size, others, and sizes like garments', () => {
    expect(groups.map((g) => g.key)).toEqual(['c', 'col', 'sz', 'f_fabric'])
    expect(groups[2].options.map((o) => o.label)).toEqual(['S', 'M', 'L', 'XL'])
  })

  it('ORs inside a group and ANDs across groups, price and stock', () => {
    expect(ids({ col: 'red' })).toEqual([0, 2])
    expect(ids({ col: 'red,blue' })).toEqual([0, 1, 2])
    expect(ids({ col: 'blue', sz: 'xl' })).toEqual([1])
    expect(ids({ c: 'sarees,cotton', stock: '1' })).toEqual([0])
    expect(ids({ f_fabric: 'silk' })).toEqual([2])
    expect(ids({ pmin: '400', pmax: '1000' })).toEqual([0])
    expect(ids({ c: 'unknown', col: 'green' })).toEqual([0, 1, 2]) // unknown values are ignored
  })

  it('counts each option against the other groups only', () => {
    const p = parsePicked({ col: 'red', sz: 'xl' }, groups)
    expect(Object.fromEntries(optionCounts(facts, p, 'col'))).toEqual({ blue: 1 }) // with size XL picked
    expect(Object.fromEntries(optionCounts(facts, p, 'sz'))).toEqual({ m: 1, l: 1 }) // with Red picked
  })

  it('builds shareable URLs and toggles values', () => {
    const p = parsePicked({ c: 'sarees', col: 'Red' }, groups)
    expect(filterHref(toggled(p, 'col', 'blue'), { q: 'silk' })).toBe('/?q=silk&c=sarees&col=red,blue')
    expect(filterHref({ ...toggled(p, 'c', 'sarees'), stock: true, pmin: 100 }, {})).toBe('/?col=red&stock=1&pmin=100')
  })
})
