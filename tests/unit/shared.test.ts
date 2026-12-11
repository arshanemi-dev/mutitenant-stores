import { describe, expect, it } from 'vitest'
import { formatINR, toPaise } from '@/lib/shared/money'
import { checkGstin, gstinCheckChar } from '@/lib/shared/gstin'
import { amountInWords } from '@/lib/shared/amountInWords'
import { computeBill, computeLine } from '@/lib/shared/gst'
import { autoSku, effectivePrice, indexNodes, leafNodes, priceRange, type TreeNode } from '@/lib/shared/priceTree'
import { daysLeft, periodBounds, periodEndDate, toISODate } from '@/lib/shared/periods'
import { defaultPrefix, financialYear, formatBillNo } from '@/lib/shared/billNumber'
import { ageBucket, allocateOldestFirst, paymentStatusFor } from '@/lib/shared/allocation'
import { contrastRatio, normalizeTheme, themeCssVars } from '@/lib/shared/theme'
import { checkStoreSlug, normalizeMobile, slugify } from '@/lib/shared/text'
import { isDemoMobile } from '@/lib/shared/demo'

describe('money', () => {
  it('formats Indian style', () => {
    expect(formatINR(48230000)).toBe('₹4,82,300.00')
    expect(formatINR(-1250)).toBe('-₹12.50')
  })
  it('parses rupees to paise', () => {
    expect(toPaise('1,234.5')).toBe(123450)
    expect(toPaise('450')).toBe(45000)
    expect(toPaise('1.234')).toBeNull()
    expect(toPaise('abc')).toBeNull()
  })
})

describe('gstin', () => {
  it('accepts a valid GSTIN and reads the state', () => {
    const first14 = '27AAPFU0939F1Z'
    const valid = first14 + gstinCheckChar(first14)
    expect(valid).toBe('27AAPFU0939F1ZV')
    expect(checkGstin(valid.toLowerCase())).toEqual({ ok: true, gstin: valid, stateCode: '27' })
  })
  it('rejects a wrong check digit, bad format and unknown state', () => {
    expect(checkGstin('27AAPFU0939F1ZA').ok).toBe(false)
    expect(checkGstin('27AAPFU0939').ok).toBe(false)
    const bad = '99AAPFU0939F1Z'
    expect(checkGstin(bad + gstinCheckChar(bad)).ok).toBe(false)
  })
})

describe('amountInWords', () => {
  it('uses lakh and crore', () => {
    expect(amountInWords(0)).toBe('Rupees Zero Only')
    expect(amountInWords(1245000)).toBe('Rupees Twelve Thousand Four Hundred Fifty Only')
    expect(amountInWords(10000000)).toBe('Rupees One Lakh Only')
    expect(amountInWords(123456789050)).toBe(
      'Rupees One Hundred Twenty Three Crore Forty Five Lakh Sixty Seven Thousand Eight Hundred Ninety and Fifty Paise Only',
    )
  })
})

describe('gst', () => {
  it('splits CGST/SGST with odd paise and keeps totals exact', () => {
    const l = computeLine({ unitPricePaise: 1001, qty: 1, gstRate: 5 }, { mode: 'exclusive', intraState: true, charged: true })
    expect(l.taxPaise).toBe(50)
    expect(l.cgstPaise + l.sgstPaise).toBe(l.taxPaise)
    const odd = computeLine({ unitPricePaise: 1010, qty: 1, gstRate: 5 }, { mode: 'exclusive', intraState: true, charged: true })
    expect(odd.taxPaise).toBe(51)
    expect([odd.cgstPaise, odd.sgstPaise]).toEqual([25, 26])
  })
  it('handles inclusive prices', () => {
    const l = computeLine({ unitPricePaise: 11800, qty: 1, gstRate: 18 }, { mode: 'inclusive', intraState: false, charged: true })
    expect(l.taxablePaise).toBe(10000)
    expect(l.igstPaise).toBe(1800)
    expect(l.totalPaise).toBe(11800)
  })
  it('charges nothing when the seller has no GSTIN', () => {
    const b = computeBill([{ unitPricePaise: 45000, qty: 2, gstRate: 5 }], { mode: 'exclusive', sellerStateCode: '24', placeOfSupply: '24', charged: false, roundOff: true })
    expect(b.taxPaise).toBe(0)
    expect(b.totalPaise).toBe(90000)
  })
  it('rounds the grand total and shows the round-off', () => {
    const b = computeBill(
      [{ unitPricePaise: 45033, qty: 3, gstRate: 5 }, { unitPricePaise: 1999, qty: 7, gstRate: 18 }],
      { mode: 'exclusive', sellerStateCode: '24', placeOfSupply: '27', charged: true, roundOff: true },
    )
    expect(b.intraState).toBe(false)
    expect(b.totalPaise % 100).toBe(0)
    expect(b.subtotalPaise + b.taxPaise + b.roundOffPaise).toBe(b.totalPaise)
    expect(b.cgstPaise).toBe(0)
  })
})

describe('price tree', () => {
  const n = (id: string, parentId: string | null, depth: number, value: string, pricePaise: number | null, isActive = true): TreeNode =>
    ({ id, parentId, depth, value, pricePaise, isActive, position: 0 })
  const nodes = [n('red', null, 1, 'Red', null), n('rs', 'red', 2, 'S', null), n('rxl', 'red', 2, 'XL', 49000),
    n('blue', null, 1, 'Blue', 47000), n('bm', 'blue', 2, 'M', null), n('bl', 'blue', 2, 'L', null, false)]
  const { byId } = indexNodes(nodes)
  it('inherits from the nearest price set', () => {
    expect(effectivePrice('rs', byId, 45000)).toEqual({ pricePaise: 45000, from: 'product', fromLabel: null })
    expect(effectivePrice('rxl', byId, 45000).pricePaise).toBe(49000)
    expect(effectivePrice('bm', byId, 45000)).toEqual({ pricePaise: 47000, from: 'parent', fromLabel: 'Blue' })
  })
  it('finds leaves and the price range of active items', () => {
    expect(leafNodes(nodes).map((x) => x.id).sort()).toEqual(['bl', 'bm', 'rs', 'rxl'])
    expect(priceRange(nodes, 45000)).toEqual([45000, 49000])
    expect(priceRange([], 30000)).toEqual([30000, 30000])
  })
  it('makes SKUs', () => expect(autoSku('krt-101', ['Red', 'X L'])).toBe('KRT-101-RED-XL'))
})

describe('periods', () => {
  const d = (s: string) => ({ y: +s.slice(0, 4), m: +s.slice(5, 7), d: +s.slice(8, 10) })
  it.each([
    ['2027-01-15', 1, '2027-02-14'], ['2027-01-15', 3, '2027-04-14'], ['2027-01-15', 12, '2028-01-14'],
    ['2027-01-31', 1, '2027-02-28'], ['2028-01-31', 1, '2028-02-29'], ['2027-01-31', 3, '2027-04-30'],
    ['2027-01-31', 12, '2028-01-30'], ['2027-04-30', 1, '2027-05-29'], ['2027-04-30', 3, '2027-07-29'],
  ])('%s + %i months ends %s', (start, months, end) => {
    expect(toISODate(periodEndDate(d(start), months))).toBe(end)
  })
  it('ends at 23:59:59 IST', () => {
    const { startsAt, endsAt } = periodBounds(d('2027-01-15'), 1)
    expect(startsAt.toISOString()).toBe('2027-01-14T18:30:00.000Z')
    expect(endsAt.toISOString()).toBe('2027-02-14T18:29:59.999Z')
    expect(daysLeft(endsAt, new Date('2027-02-10T06:00:00Z'))).toBe(4)
  })
})

describe('bill numbers', () => {
  it('uses the Indian financial year', () => {
    expect(financialYear(new Date('2026-12-08T10:00:00Z'))).toBe('26-27')
    expect(financialYear(new Date('2027-03-31T18:30:00Z'))).toBe('27-28') // 00:00 on 1 April IST
    expect(financialYear(new Date('2027-03-31T10:00:00Z'))).toBe('26-27')
  })
  it('formats within 16 characters', () => {
    expect(formatBillNo('ABCD', '26-27', 42)).toBe('ABCD/26-27/00042')
    expect(() => formatBillNo('ABCDE', '26-27', 42)).toThrow()
    expect(defaultPrefix('ABC Textiles')).toBe('AT')
    expect(defaultPrefix('Kurtiwala')).toBe('KURT')
  })
})

describe('allocation', () => {
  const t = (s: string) => new Date(s)
  it('pays oldest bills first and keeps the rest as advance', () => {
    const r = allocateOldestFirst(15000, [
      { orderId: 'b', placedAt: t('2026-11-03'), openPaise: 12000 },
      { orderId: 'a', placedAt: t('2026-11-01'), openPaise: 2000 },
    ])
    expect(r.allocations).toEqual([{ orderId: 'a', amountPaise: 2000 }, { orderId: 'b', amountPaise: 12000 }])
    expect(r.advancePaise).toBe(1000)
  })
  it('sets the status and age', () => {
    expect(paymentStatusFor(100, 0)).toBe('unpaid')
    expect(paymentStatusFor(100, 40)).toBe('partly_paid')
    expect(paymentStatusFor(100, 100)).toBe('paid')
    expect(ageBucket(t('2026-10-01'), t('2026-12-08'))).toBe('61-90')
  })
})

describe('theme', () => {
  it('falls back on bad input and keeps text readable', () => {
    const th = normalizeTheme({ primary: 'red; background:url(x)', font: 'comic' })
    expect(th.primary).toBe('#4F46E5')
    const vars = themeCssVars({ ...th, primary: '#FFFF66' })
    expect(contrastRatio(vars['--st-primary'], vars['--st-bg'])).toBeGreaterThanOrEqual(3)
    expect(contrastRatio(vars['--st-muted'], vars['--st-surface'])).toBeGreaterThanOrEqual(4.5)
    expect(normalizeTheme({ fontScale: 1.1 }).fontScale).toBe(1.125)
  })
})

describe('text', () => {
  it('normalizes Indian mobiles', () => {
    expect(normalizeMobile('098123 45678')).toBe('+919812345678')
    expect(normalizeMobile('+91 98123-45678')).toBe('+919812345678')
    expect(normalizeMobile('12345')).toBeNull()
  })
  it('checks store slugs', () => {
    expect(checkStoreSlug('demo')).toBeNull()
    expect(checkStoreSlug('app')).toMatch(/reserved/)
    expect(checkStoreSlug('Bad Slug')).toBeTruthy()
    expect(slugify('Cotton Kurti – Red!')).toBe('cotton-kurti-red')
  })
})

describe('demo mobiles', () => {
  it('only the seed range +91 90000000xx counts as demo', () => {
    expect(isDemoMobile('+919000000002')).toBe(true)
    expect(isDemoMobile('+919000000013')).toBe(true)
    expect(isDemoMobile('+919000000123')).toBe(false)
    expect(isDemoMobile('+919811122233')).toBe(false)
    expect(isDemoMobile('919000000002')).toBe(false)
  })
})
