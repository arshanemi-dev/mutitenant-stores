// GST maths for bills. All values are whole paise. One place for the rules, used by the
// checkout review, place-order and the PDF (plans/10-bills-and-whatsapp.md#gst-maths-libsharedgstts).

export type PriceMode = 'exclusive' | 'inclusive'

export type LineInput = {
  unitPricePaise: number
  qty: number
  gstRate: number // percent, e.g. 5, 12, 18
  /** All discounts on this line in paise (its own % plus its share of the order discount). */
  discountPaise?: number
}

export type LineResult = LineInput & {
  grossPaise: number // unit × qty − discount, as entered (GST-inclusive in inclusive mode)
  taxablePaise: number
  taxPaise: number
  cgstPaise: number
  sgstPaise: number
  igstPaise: number
  totalPaise: number
}

export type BillTotals = {
  lines: LineResult[]
  subtotalPaise: number // sum of taxable values
  cgstPaise: number
  sgstPaise: number
  igstPaise: number
  taxPaise: number
  roundOffPaise: number
  totalPaise: number
  intraState: boolean
}

export function computeLine(line: LineInput, opts: { mode: PriceMode; intraState: boolean; charged: boolean }): LineResult {
  const grossPaise = Math.max(0, line.unitPricePaise * line.qty - (line.discountPaise ?? 0))
  const rate = opts.charged ? line.gstRate : 0
  let taxablePaise: number
  let taxPaise: number
  if (opts.mode === 'inclusive') {
    taxablePaise = Math.round((grossPaise * 100) / (100 + rate))
    taxPaise = grossPaise - taxablePaise
  } else {
    taxablePaise = grossPaise
    taxPaise = Math.round((taxablePaise * rate) / 100)
  }
  const cgstPaise = opts.intraState ? Math.floor(taxPaise / 2) : 0
  const sgstPaise = opts.intraState ? taxPaise - cgstPaise : 0
  const igstPaise = opts.intraState ? 0 : taxPaise
  return { ...line, gstRate: rate, grossPaise, taxablePaise, taxPaise, cgstPaise, sgstPaise, igstPaise, totalPaise: taxablePaise + taxPaise }
}

/**
 * @param sellerStateCode the seller's GST state code
 * @param placeOfSupply   the state code of the shipping address
 * @param charged         false when the seller has no GSTIN (no GST can be charged)
 */
export function computeBill(
  lines: LineInput[],
  opts: { mode: PriceMode; sellerStateCode: string; placeOfSupply: string; charged: boolean; roundOff: boolean },
): BillTotals {
  const intraState = opts.sellerStateCode === opts.placeOfSupply
  const results = lines.map((l) => computeLine(l, { mode: opts.mode, intraState, charged: opts.charged }))
  const sum = (k: keyof LineResult) => results.reduce((s, l) => s + (l[k] as number), 0)
  const subtotalPaise = sum('taxablePaise')
  const cgstPaise = sum('cgstPaise')
  const sgstPaise = sum('sgstPaise')
  const igstPaise = sum('igstPaise')
  const taxPaise = cgstPaise + sgstPaise + igstPaise
  const exact = subtotalPaise + taxPaise
  const totalPaise = opts.roundOff ? Math.round(exact / 100) * 100 : exact
  return { lines: results, subtotalPaise, cgstPaise, sgstPaise, igstPaise, taxPaise, roundOffPaise: totalPaise - exact, totalPaise, intraState }
}

export const GST_RATES = [0, 5, 12, 18, 28] as const
