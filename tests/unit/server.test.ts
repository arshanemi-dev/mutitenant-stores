import { describe, expect, it } from 'vitest'
import { sanitizeDescription } from '@/lib/server/security/sanitize'
import { billShareToken, checkShareSig, parseShareToken } from '@/lib/server/bills/share'
import { checkTree } from '@/lib/server/repos/products'
import { htmlToText, textToHtml } from '@/lib/shared/richText'
import { themeCssVars, normalizeTheme } from '@/lib/shared/theme'

describe('description cleaner', () => {
  it('keeps simple formatting and drops scripts, handlers and bad links', () => {
    const out = sanitizeDescription('<p onclick="x()">Hi <b>there</b><script>alert(1)</script><img src=x onerror=alert(1)></p><a href="javascript:alert(1)">bad</a><a href="https://ok.example">ok</a>')
    expect(out).toContain('<p>Hi <b>there</b>')
    expect(out).not.toMatch(/script|onerror|onclick|javascript:|<img/i)
    expect(out).toContain('<a href="https://ok.example" rel="noopener nofollow ugc" target="_blank">ok</a>')
  })
  it('closes open tags and escapes stray brackets', () => {
    expect(sanitizeDescription('<ul><li>One<li>Two')).toBe('<ul><li>One<li>Two</li></li></ul>')
    expect(sanitizeDescription('5 < 6 & 7 > 3')).toBe('5 &lt; 6 &amp; 7 &gt; 3')
  })
})

describe('plain text ↔ description', () => {
  it('turns bullets and paragraphs into HTML and back', () => {
    const text = 'Soft cotton.\n\n- Length 44"\n- Machine wash'
    const html = textToHtml(text)
    expect(html).toBe('<p>Soft cotton.</p><ul><li>Length 44"</li><li>Machine wash</li></ul>')
    expect(htmlToText(html)).toBe(text)
    expect(textToHtml('<b>x</b>')).toBe('<p>&lt;b&gt;x&lt;/b&gt;</p>')
  })
})

describe('bill share links', () => {
  it('only accept the right signature for the current salt', () => {
    const id = '0f8fad5b-d9cb-469f-a165-70867728950e'
    const token = billShareToken(id, 'salt-1')
    const t = parseShareToken(token)!
    expect(t.invoiceId).toBe(id)
    expect(checkShareSig(id, 'salt-1', t.sig)).toBe(true)
    expect(checkShareSig(id, 'salt-2', t.sig)).toBe(false) // rotating the salt revokes old links
    expect(parseShareToken(`${id}.nothex`)).toBeNull()
    expect(parseShareToken('../../etc/passwd')).toBeNull()
  })
})

describe('variant tree rules', () => {
  const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
  const levels = [{ name: 'Color', kind: 'color' as const }, { name: 'Size', kind: 'size' as const }]
  it('accepts a proper Color → Size tree', () => {
    const nodes = [
      { id: id(1), parentId: null, depth: 1, value: 'Red', pricePaise: null, isActive: true, position: 0 },
      { id: id(2), parentId: id(1), depth: 2, value: 'M', pricePaise: null, sku: 'A-RED-M', stock: 3, isActive: true, position: 0 },
    ]
    expect(checkTree({ sku: 'A', levels, nodes })).toEqual({})
  })
  it('catches a colour with no size, the same value twice, a missing SKU and a reused SKU', () => {
    const nodes = [
      { id: id(1), parentId: null, depth: 1, value: 'Red', pricePaise: null, isActive: true, position: 0 },
      { id: id(2), parentId: null, depth: 1, value: 'red', pricePaise: null, isActive: true, position: 1 },
      { id: id(3), parentId: id(2), depth: 2, value: 'M', pricePaise: null, sku: null, stock: 1, isActive: true, position: 0 },
      { id: id(4), parentId: id(2), depth: 2, value: 'L', pricePaise: null, sku: 'A', stock: 1, isActive: true, position: 1 },
    ]
    const e = checkTree({ sku: 'A', levels, nodes })
    expect(e.nodes).toMatch(/needs at least one Size/)
    expect(e[`nodes.${id(2)}`]).toMatch(/twice/)
    expect(e[`nodes.${id(3)}`]).toMatch(/needs a SKU/)
    expect(e[`nodes.${id(4)}`]).toMatch(/used twice/)
  })
})

describe('store theme safety', () => {
  it('never lets a bad value into the CSS', () => {
    const t = normalizeTheme({ primary: 'red;}body{display:none', font: 'comic', fontScale: 9 })
    const css = Object.values(themeCssVars(t)).join(';')
    expect(css).not.toMatch(/[{}]|display/)
    expect(t.font).toBe('inter')
  })
})
