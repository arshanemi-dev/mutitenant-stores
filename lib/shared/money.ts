// Money is always an integer number of paise (₹1 = 100 paise). No floats in storage.

const inr = new Intl.NumberFormat('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const inr0 = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 0 })

/** 1234500 → "₹12,345.00" */
export function formatINR(paise: number, opts: { symbol?: boolean; decimals?: boolean } = {}): string {
  const { symbol = true, decimals = true } = opts
  const sign = paise < 0 ? '-' : ''
  const abs = Math.abs(paise) / 100
  const body = decimals ? inr.format(abs) : inr0.format(Math.round(abs))
  return `${sign}${symbol ? '₹' : ''}${body}`
}

/** "1,234.5" | 1234.5 → 123450 paise. Returns null when it is not a valid amount. */
export function toPaise(input: string | number): number | null {
  const s = String(input).replace(/[,\s₹]/g, '').trim()
  if (!/^\d+(\.\d{1,2})?$/.test(s)) return null
  const [whole, frac = ''] = s.split('.')
  const value = Number(whole) * 100 + Number(frac.padEnd(2, '0'))
  return Number.isSafeInteger(value) ? value : null
}

/** 123450 → "1234.50" (for input fields) */
export function paiseToInput(paise: number | null | undefined): string {
  if (paise == null) return ''
  return (paise / 100).toFixed(2).replace(/\.00$/, '')
}
