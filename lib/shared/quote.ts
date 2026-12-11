// Prices of an open order (quotation): rate × qty, a % discount per line, and one discount for the
// whole order (% or ₹). The order discount is spread over the lines, so every product's selling
// price carries its part and GST is worked out on each line's real value (plans/16 §2).

export type OrderDiscount = { kind: 'pct' | 'amount' | null; value: number } // pct: 0–100, amount: paise
export type QuoteLineInput = { unitPaise: number; qty: number; discountPct: number }
export type QuoteLine = QuoteLineInput & {
  grossPaise: number        // rate × qty
  lineDiscountPaise: number // this line's own %
  orderSharePaise: number   // this line's part of the order discount
  discountPaise: number     // both together
  netPaise: number          // gross − discount
}
export type Quote = { lines: QuoteLine[]; itemsTotalPaise: number; lineDiscountPaise: number; orderDiscountPaise: number; discountPaise: number; netPaise: number }

const clampPct = (p: number) => Math.min(100, Math.max(0, Number.isFinite(p) ? p : 0))

/** Splits `amount` over `weights` in proportion, in whole paise, so the parts add up exactly. */
export function splitByWeight(amount: number, weights: number[]): number[] {
  const total = weights.reduce((s, w) => s + w, 0)
  if (amount <= 0 || total <= 0) return weights.map(() => 0)
  const exact = weights.map((w) => (amount * w) / total)
  const parts = exact.map(Math.floor)
  let left = amount - parts.reduce((s, p) => s + p, 0)
  // The biggest leftover fractions get the remaining paise.
  const order = exact.map((e, i) => [e - Math.floor(e), i] as const).sort((a, b) => b[0] - a[0] || a[1] - b[1])
  for (const [, i] of order) { if (left <= 0) break; parts[i]++; left-- }
  return parts
}

export function priceQuote(lines: QuoteLineInput[], discount: OrderDiscount): Quote {
  const base = lines.map((l) => {
    const grossPaise = Math.max(0, Math.round(l.unitPaise)) * Math.max(0, Math.trunc(l.qty))
    const lineDiscountPaise = Math.round((grossPaise * clampPct(l.discountPct)) / 100)
    return { ...l, grossPaise, lineDiscountPaise, after: grossPaise - lineDiscountPaise }
  })
  const afterTotal = base.reduce((s, l) => s + l.after, 0)
  let shares: number[]
  if (discount.kind === 'pct') shares = base.map((l) => Math.round((l.after * clampPct(discount.value)) / 100))
  else if (discount.kind === 'amount') shares = splitByWeight(Math.min(Math.max(0, Math.round(discount.value)), afterTotal), base.map((l) => l.after))
  else shares = base.map(() => 0)
  const out: QuoteLine[] = base.map(({ after, ...l }, i) => ({
    ...l, orderSharePaise: shares[i], discountPaise: l.lineDiscountPaise + shares[i], netPaise: after - shares[i],
  }))
  const sum = (k: keyof QuoteLine) => out.reduce((s, l) => s + (l[k] as number), 0)
  return {
    lines: out, itemsTotalPaise: sum('grossPaise'), lineDiscountPaise: sum('lineDiscountPaise'),
    orderDiscountPaise: sum('orderSharePaise'), discountPaise: sum('discountPaise'), netPaise: sum('netPaise'),
  }
}

/** "ST/26-27/00042" → 42 when it follows the store's pattern, else null. */
export function invoiceSeq(invoiceNo: string, prefix: string, fy: string): number | null {
  const m = new RegExp(`^${prefix}/${fy.replace('-', '\\-')}/(\\d{1,7})$`).exec(invoiceNo.trim().toUpperCase())
  return m ? Number(m[1]) : null
}

/** Order numbers are separate from invoice numbers: ORD-00001, ORD-00002… */
export const formatOrderNo = (seq: number) => `ORD-${String(seq).padStart(5, '0')}`
