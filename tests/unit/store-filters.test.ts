import { describe, expect, it } from 'vitest'
import { applyFilters, facets, filterHref, parsePicked, toggled } from '@/lib/shared/storeFilters'

const red = { value: 'Red', hex: '#f00' }, blue = { value: 'Blue', hex: '#00f' }
const items = [
  { id: 'a', categoryIds: ['k1'], colors: [red, blue], sizes: ['M', 'L'], inStock: true },
  { id: 'b', categoryIds: ['k2'], colors: [blue], sizes: ['XL', 'S'], inStock: false },
  { id: 'c', categoryIds: [], colors: [{ value: ' red ', hex: '#e00' }], sizes: [], inStock: true },
]
const cat = (s: string) => ({ sarees: 'k1', cotton: 'k2' } as Record<string, string>)[s]
const ids = (p: ReturnType<typeof parsePicked>) => applyFilters(items, p, cat).map((x) => x.id)

describe('store filters', () => {
  it('ORs inside a group and ANDs across groups', () => {
    expect(ids(parsePicked({ col: 'red' }))).toEqual(['a', 'c'])
    expect(ids(parsePicked({ col: 'red,blue' }))).toEqual(['a', 'b', 'c'])
    expect(ids(parsePicked({ col: 'blue', sz: 'xl' }))).toEqual(['b'])
    expect(ids(parsePicked({ c: 'sarees,cotton', stock: '1' }))).toEqual(['a'])
    expect(ids(parsePicked({ c: 'unknown' }))).toEqual(['a', 'b', 'c'])
  })

  it('counts colours case-insensitively and sorts sizes like garments', () => {
    const f = facets(items)
    expect(f.colors.map((c) => [c.key, c.count])).toEqual([['blue', 2], ['red', 2]])
    expect(f.sizes.map((s) => s.label)).toEqual(['S', 'M', 'L', 'XL'])
    expect(f.inStock).toBe(2)
  })

  it('builds shareable URLs and toggles values', () => {
    const p = parsePicked({ c: 'sarees', col: 'Red' })
    expect(filterHref(toggled(p, 'col', 'blue'), { q: 'silk' })).toBe('/?q=silk&c=sarees&col=red,blue')
    expect(filterHref(toggled(p, 'c', 'sarees'), {})).toBe('/?col=red')
    expect(filterHref({ c: [], col: [], sz: [], stock: false }, {})).toBe('/')
  })
})
