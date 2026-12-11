import { describe, expect, it } from 'vitest'
import { invoiceSeq, priceQuote, splitByWeight } from '@/lib/shared/quote'
import { computeBill } from '@/lib/shared/gst'

describe('order discount split', () => {
  it('splits an amount by value, in whole paise, adding up exactly', () => {
    expect(splitByWeight(100, [1, 1, 1])).toEqual([34, 33, 33])
    expect(splitByWeight(1000, [3000, 1000])).toEqual([750, 250])
    expect(splitByWeight(7, [0, 0])).toEqual([0, 0])
    const parts = splitByWeight(12345, [101, 202, 303, 404])
    expect(parts.reduce((s, p) => s + p, 0)).toBe(12345)
  })
})

describe('quote prices', () => {
  it('applies the line % first, then the order discount on what is left', () => {
    const q = priceQuote([{ unitPaise: 45000, qty: 4, discountPct: 10 }, { unitPaise: 20000, qty: 10, discountPct: 0 }], { kind: 'amount', value: 34000 })
    // gross 180000 + 200000; line % 18000 → 162000 + 200000 = 362000 left; ₹340 spread 152.15 / 187.85
    expect(q.itemsTotalPaise).toBe(380000)
    expect(q.lineDiscountPaise).toBe(18000)
    expect(q.orderDiscountPaise).toBe(34000)
    expect(q.lines.map((l) => l.orderSharePaise)).toEqual([15215, 18785])
    expect(q.netPaise).toBe(380000 - 18000 - 34000)
  })
  it('a % order discount takes the same % off every product', () => {
    const q = priceQuote([{ unitPaise: 10000, qty: 3, discountPct: 0 }, { unitPaise: 5000, qty: 1, discountPct: 50 }], { kind: 'pct', value: 10 })
    expect(q.lines.map((l) => l.orderSharePaise)).toEqual([3000, 250])
    expect(q.netPaise).toBe(30000 + 2500 - 3250)
  })
  it('never lets a ₹ discount go above the order value, or a % above 100', () => {
    expect(priceQuote([{ unitPaise: 1000, qty: 1, discountPct: 0 }], { kind: 'amount', value: 999999 }).netPaise).toBe(0)
    expect(priceQuote([{ unitPaise: 1000, qty: 1, discountPct: 250 }], { kind: null, value: 0 }).netPaise).toBe(0)
  })
  it('GST is worked out on the discounted value of each line', () => {
    const q = priceQuote([{ unitPaise: 100000, qty: 1, discountPct: 10 }], { kind: null, value: 0 })
    const b = computeBill([{ unitPricePaise: 100000, qty: 1, gstRate: 5, discountPaise: q.lines[0].discountPaise }], { mode: 'exclusive', sellerStateCode: '24', placeOfSupply: '24', charged: true, roundOff: false })
    expect(b.subtotalPaise).toBe(90000)
    expect(b.taxPaise).toBe(4500)
    expect(b.totalPaise).toBe(94500)
  })
})

describe('invoice numbers', () => {
  it('reads the running number only when it follows the store pattern', () => {
    expect(invoiceSeq('ST/26-27/00042', 'ST', '26-27')).toBe(42)
    expect(invoiceSeq('st/26-27/7', 'ST', '26-27')).toBe(7)
    expect(invoiceSeq('ST/25-26/00042', 'ST', '26-27')).toBeNull()
    expect(invoiceSeq('INV-42', 'ST', '26-27')).toBeNull()
  })
})
