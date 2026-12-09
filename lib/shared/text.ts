// Small text helpers shared by server and browser.

export const RESERVED_SLUGS = new Set([
  'www', 'app', 'api', 'admin', 'master', 'cdn', 'mail', 'static', 'assets', 'help', 'support',
  'status', 'blog', 'docs', 'dev', 'test', 'store', 'shop', 'login', 'billing', 'media',
])

/** "Cotton Kurti – Red!" → "cotton-kurti-red" */
export function slugify(s: string, max = 60): string {
  return s
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, max)
    .replace(/-+$/g, '')
}

export function checkStoreSlug(slug: string): string | null {
  if (!/^[a-z0-9](?:[a-z0-9-]{1,30}[a-z0-9])$/.test(slug)) return 'Use 3–32 lowercase letters, numbers or dashes'
  if (slug.includes('--')) return 'Do not use two dashes together'
  if (RESERVED_SLUGS.has(slug)) return 'This name is reserved — please pick another'
  return null
}

/** India mobile → E.164 (+91XXXXXXXXXX). Returns null if it is not a valid Indian mobile. */
export function normalizeMobile(raw: string): string | null {
  let d = raw.replace(/[^\d+]/g, '')
  if (d.startsWith('+91')) d = d.slice(3)
  else if (d.startsWith('0091')) d = d.slice(4)
  else if (d.length === 12 && d.startsWith('91')) d = d.slice(2)
  else if (d.length === 11 && d.startsWith('0')) d = d.slice(1)
  return /^[6-9]\d{9}$/.test(d) ? `+91${d}` : null
}

export const maskMobile = (m: string | null | undefined) => (m ? `${m.slice(0, 3)} ******${m.slice(-4)}` : '')
export function maskEmail(e: string | null | undefined) {
  if (!e) return ''
  const [u, d] = e.split('@')
  return `${u.slice(0, 2)}${'*'.repeat(Math.max(1, u.length - 2))}@${d}`
}

export const isEmail = (s: string) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(s)

export function initials(name: string) {
  return name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]?.toUpperCase()).join('') || '?'
}

export function formatDate(d: Date | string, withTime = false) {
  const date = typeof d === 'string' ? new Date(d) : d
  return date.toLocaleString('en-IN', {
    timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', year: 'numeric',
    ...(withTime ? { hour: '2-digit', minute: '2-digit' } : {}),
  })
}
