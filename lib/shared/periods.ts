// Subscription periods in calendar months, India time (plans/06 §5 "Period maths").
// A period that starts on date D ends at 23:59:59 IST on the day before D + N months;
// when that day doesn't exist (31 Jan + 1 month) it ends on the last day of that month.

export type BillingPeriod = 'monthly' | 'quarterly' | 'half_yearly' | 'yearly' | 'three_years'
export const PERIOD_MONTHS: Record<BillingPeriod, 1 | 3 | 6 | 12 | 36> = { monthly: 1, quarterly: 3, half_yearly: 6, yearly: 12, three_years: 36 }
export const PERIOD_LABEL: Record<BillingPeriod, string> = { monthly: 'Monthly', quarterly: 'Quarterly', half_yearly: 'Half-yearly', yearly: 'Yearly', three_years: '3 years' }
/** Short unit for prices: ₹999 / month, ₹4,999 / 6 months. */
export const PERIOD_UNIT: Record<BillingPeriod, string> = { monthly: 'month', quarterly: '3 months', half_yearly: '6 months', yearly: 'year', three_years: '3 years' }

const IST_OFFSET_MIN = 330

/** A calendar date as { y, m (1-12), d }. */
export type CalDate = { y: number; m: number; d: number }

export const daysInMonth = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate()

export function addMonthsClamped(date: CalDate, months: number): { date: CalDate; clamped: boolean } {
  const total = date.y * 12 + (date.m - 1) + months
  const y = Math.floor(total / 12)
  const m = (total % 12) + 1
  const dim = daysInMonth(y, m)
  return date.d > dim ? { date: { y, m, d: dim }, clamped: true } : { date: { y, m, d: date.d }, clamped: false }
}

function addDays(date: CalDate, days: number): CalDate {
  const t = new Date(Date.UTC(date.y, date.m - 1, date.d) + days * 86400000)
  return { y: t.getUTCFullYear(), m: t.getUTCMonth() + 1, d: t.getUTCDate() }
}

/** The last calendar day of a period that starts on `start`. */
export function periodEndDate(start: CalDate, months: number): CalDate {
  const { date, clamped } = addMonthsClamped(start, months)
  return clamped ? date : addDays(date, -1)
}

/** IST calendar date of an instant. */
export function istDate(at: Date): CalDate {
  const t = new Date(at.getTime() + IST_OFFSET_MIN * 60000)
  return { y: t.getUTCFullYear(), m: t.getUTCMonth() + 1, d: t.getUTCDate() }
}

/** 00:00:00 IST of a calendar date, as a UTC instant. */
export function istStartOfDay(d: CalDate): Date {
  return new Date(Date.UTC(d.y, d.m - 1, d.d) - IST_OFFSET_MIN * 60000)
}

/** 23:59:59.999 IST of a calendar date. */
export function istEndOfDay(d: CalDate): Date {
  return new Date(istStartOfDay(d).getTime() + 86400000 - 1)
}

export function periodBounds(start: CalDate, months: number): { startsAt: Date; endsAt: Date } {
  return { startsAt: istStartOfDay(start), endsAt: istEndOfDay(periodEndDate(start, months)) }
}

/** Next day after a calendar date (for "renew starts the day after the current end"). */
export const nextDay = (d: CalDate) => addDays(d, 1)

export const toISODate = (d: CalDate) => `${d.y}-${String(d.m).padStart(2, '0')}-${String(d.d).padStart(2, '0')}`

export function parseISODate(s: string): CalDate | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s)
  if (!m) return null
  const d = { y: +m[1], m: +m[2], d: +m[3] }
  return d.m >= 1 && d.m <= 12 && d.d >= 1 && d.d <= daysInMonth(d.y, d.m) ? d : null
}

/** Whole days left until `endsAt` (0 on the last day). */
export function daysLeft(endsAt: Date, now: Date = new Date()): number {
  const a = istDate(now)
  const b = istDate(endsAt)
  return Math.round((Date.UTC(b.y, b.m - 1, b.d) - Date.UTC(a.y, a.m - 1, a.d)) / 86400000)
}

/** "= ₹X per month" helper for comparing plans. */
export const perMonthPaise = (pricePaise: number, months: number) => Math.round(pricePaise / months)
