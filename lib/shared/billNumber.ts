// Bill numbers: {PREFIX}/{FY}/{seq} — at most 16 characters (GST rule), no gaps per store
// per financial year (April → March, India time).

import { istDate } from './periods'

/** Financial year label for an instant, e.g. 2026-12-08 → "26-27", 2027-03-31 → "26-27". */
export function financialYear(at: Date): string {
  const d = istDate(at)
  const startYear = d.m >= 4 ? d.y : d.y - 1
  return `${String(startYear % 100).padStart(2, '0')}-${String((startYear + 1) % 100).padStart(2, '0')}`
}

export const MAX_BILL_NO_LENGTH = 16
export const PREFIX_FORMAT = /^[A-Z]{1,4}$/

export function formatBillNo(prefix: string, fy: string, seq: number): string {
  const no = `${prefix}/${fy}/${String(seq).padStart(5, '0')}`
  if (no.length > MAX_BILL_NO_LENGTH) throw new Error(`Bill number ${no} is longer than ${MAX_BILL_NO_LENGTH} characters`)
  return no
}

/** Default prefix from a store name: "ABC Textiles" → "ABCT" (max 4 letters). */
export function defaultPrefix(storeName: string): string {
  const words = storeName.toUpperCase().replace(/[^A-Z ]/g, ' ').split(/\s+/).filter(Boolean)
  const initials = words.map((w) => w[0]).join('')
  const out = (initials.length >= 2 ? initials : (words[0] ?? 'BILL')).slice(0, 4)
  return out || 'BILL'
}
