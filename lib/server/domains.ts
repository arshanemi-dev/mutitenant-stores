import 'server-only'
import { resolve4, resolveCname } from 'node:dns/promises'
import { ApiError } from './api'
import { env } from './env'
import { r2Configured, setR2Cors } from './storage/providers'
import { isUniqueViolation, type Db, type Queryable } from './db'
import { audit } from './security/limits'

// A seller's own domain (shop.seller.com or seller.com) opening their store.
//
// With VERCEL_API_TOKEN + VERCEL_PROJECT_ID the domain is added to the Vercel project for you and
// checked through Vercel (DNS + HTTPS certificate). Without them, add the domain in Vercel by hand;
// the check then looks at DNS: the domain must point where the app host points.

export type DnsRecord = { type: 'A' | 'CNAME' | 'TXT'; name: string; value: string; why: string }
export type DomainRow = {
  id: string; store_id: string; host: string; kind: 'subdomain' | 'custom'; status: 'pending' | 'verifying' | 'active' | 'error' | 'removed'
  is_primary: boolean; verification: { records?: DnsRecord[]; mode?: 'vercel' | 'manual' } | null; last_error: string | null; last_checked_at: Date | null
}

export const vercelConfigured = () => Boolean(env.VERCEL_API_TOKEN && env.VERCEL_PROJECT_ID)
const FALLBACK_A = '76.76.21.21'
const FALLBACK_CNAME = 'cname.vercel-dns.com'

/** "https://Shop.Seller.com/x" → "shop.seller.com", or an error message. */
/** allowPlatformRoot: only the master may give the platform's own bare domain to a store. */
export function cleanDomain(raw: string, allowPlatformRoot = true): { host: string } | { error: string } {
  const host = raw.trim().toLowerCase().replace(/^[a-z]+:\/\//, '').replace(/[/?#].*$/, '').replace(/:\d+$/, '').replace(/\.$/, '')
  if (!/^(?=.{4,253}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(host)) return { error: 'Enter a domain like shop.yourbrand.com' }
  const platform = env.PLATFORM_DOMAIN.toLowerCase().replace(/:\d+$/, '')
  // The platform's own bare domain (blousekart.com, or www.) may open ONE store — the platform's own
  // shop. Other names on it ({slug}.blousekart.com, app.) belong to the platform.
  if (!allowPlatformRoot && (host === platform || host === `www.${platform}`)) return { error: `${platform} belongs to the platform. Use your own domain, e.g. shop.yourbrand.com` }
  if (host !== platform && host !== `www.${platform}` && host.endsWith(`.${platform}`)) return { error: `Names on ${platform} are made by the platform. Use ${platform} itself or the seller's own domain.` }
  if (/(^|\.)(vercel\.app|vercel-dns\.com|localhost)$/.test(host)) return { error: 'This domain can’t be used' }
  return { host }
}

/** Apex = "seller.com" (needs an A record); anything deeper is a sub-domain (CNAME). Good enough for .com/.in/.co.in. */
const isApex = (host: string) => {
  const parts = host.split('.')
  const twoPartTld = /\.(co|net|org|gov|ac|edu|firm|gen|ind)\.[a-z]{2}$/.test(host)
  return parts.length === (twoPartTld ? 3 : 2)
}

// ── Vercel REST API ──────────────────────────────────────────────────────────
async function vercel<T = any>(method: string, path: string, body?: unknown): Promise<{ status: number; data: T }> {
  const url = new URL(`https://api.vercel.com${path}`)
  if (env.VERCEL_TEAM_ID) url.searchParams.set('teamId', env.VERCEL_TEAM_ID)
  const res = await fetch(url, {
    method, body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(15000),
    headers: { Authorization: `Bearer ${env.VERCEL_API_TOKEN}`, ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
  })
  const data = (await res.json().catch(() => ({}))) as T
  return { status: res.status, data }
}
const vercelError = (d: any, fallback: string) => d?.error?.message ?? fallback
const project = () => encodeURIComponent(env.VERCEL_PROJECT_ID!)

async function vercelAdd(host: string) {
  const r = await vercel('POST', `/v10/projects/${project()}/domains`, { name: host })
  if (r.status === 200) return
  if (r.status === 409 && /already.*(this project|assigned to a project on this account)/i.test(vercelError(r.data, ''))) return
  throw new ApiError(r.status === 409 ? 409 : 502, `Vercel: ${vercelError(r.data, 'could not add the domain')}`)
}

const platformRoot = () => env.PLATFORM_DOMAIN.toLowerCase().replace(/:\d+$/, '')
/** blousekart.com ↔ www.blousekart.com: the other name of the pair, or null for any other host. */
function rootTwin(host: string) {
  const p = platformRoot()
  return host === p ? `www.${p}` : host === `www.${p}` ? p : null
}

/**
 * The platform's bare domain opens a store: the claimed name must serve the site (no Vercel redirect,
 * e.g. the default blousekart.com → www) and its twin must redirect to it (308), never to app.
 */
async function vercelPointRoot(host: string) {
  const twin = rootTwin(host)
  if (!twin) return
  const at = (h: string) => `/v9/projects/${project()}/domains/${encodeURIComponent(h)}`
  const main = await vercel('PATCH', at(host), { redirect: null, redirectStatusCode: null })
  if (main.status !== 200) throw new ApiError(502, `Vercel: ${vercelError(main.data, `could not stop ${host} redirecting`)}`)
  const cur = await vercel<any>('GET', at(twin))
  const r = cur.status === 404
    ? await vercel('POST', `/v10/projects/${project()}/domains`, { name: twin, redirect: host, redirectStatusCode: 308 })
    : cur.data?.redirect === host ? cur : await vercel('PATCH', at(twin), { redirect: host, redirectStatusCode: 308 })
  if (r.status !== 200) throw new ApiError(502, `Vercel: ${vercelError(r.data, `could not redirect ${twin} to ${host}`)}`)
}

async function vercelCheck(host: string): Promise<{ ok: boolean; records: DnsRecord[]; error?: string }> {
  const name = encodeURIComponent(host)
  let pd = await vercel<any>('GET', `/v9/projects/${project()}/domains/${name}`)
  if (pd.status === 404) { await vercelAdd(host); pd = await vercel<any>('GET', `/v9/projects/${project()}/domains/${name}`) }
  if (pd.status !== 200) return { ok: false, records: [], error: `Vercel: ${vercelError(pd.data, 'domain not found on the project')}` }
  if (!pd.data.verified) {
    const v = await vercel<any>('POST', `/v9/projects/${project()}/domains/${name}/verify`)
    if (v.status === 200 && v.data.verified) pd.data.verified = true
  }
  const cfg = await vercel<any>('GET', `/v6/domains/${name}/config`)
  const ip = cfg.data?.recommendedIPv4?.find((x: any) => x.rank === 1)?.value?.[0] ?? FALLBACK_A
  const cname = (cfg.data?.recommendedCNAME?.find((x: any) => x.rank === 1)?.value ?? FALLBACK_CNAME).replace(/\.$/, '')
  const records: DnsRecord[] = [isApex(host)
    ? { type: 'A', name: '@', value: ip, why: 'Points the domain to the store' }
    : { type: 'CNAME', name: host.split('.')[0], value: cname, why: 'Points the domain to the store' }]
  for (const v of pd.data.verification ?? []) {
    records.push({ type: v.type, name: v.domain, value: v.value, why: 'Proves the domain is yours (only needed when Vercel asks for it)' })
  }
  const ok = !!pd.data.verified && cfg.status === 200 && cfg.data?.misconfigured === false
  return { ok, records, error: ok ? undefined : !pd.data.verified ? 'Waiting for the TXT record' : 'Waiting for the DNS record' }
}

// ── Manual mode: compare DNS with the app host ───────────────────────────────
async function ipsOf(host: string): Promise<string[]> {
  const out = new Set<string>()
  let name = host
  for (let i = 0; i < 4; i++) { // follow up to 4 CNAMEs
    const c = await resolveCname(name).catch(() => [] as string[])
    if (!c.length) break
    name = c[0]
  }
  for (const ip of await resolve4(name).catch(() => [] as string[])) out.add(ip)
  return [...out]
}

async function manualCheck(host: string): Promise<{ ok: boolean; records: DnsRecord[]; error?: string }> {
  const records: DnsRecord[] = [isApex(host)
    ? { type: 'A', name: '@', value: FALLBACK_A, why: 'Points the domain to the store (use the value Vercel shows, if different)' }
    : { type: 'CNAME', name: host.split('.')[0], value: FALLBACK_CNAME, why: 'Points the domain to the store (use the value Vercel shows, if different)' }]
  const appHost = env.APP_HOST.replace(/:\d+$/, '')
  const [mine, app] = await Promise.all([ipsOf(host), ipsOf(appHost)])
  if (!mine.length) return { ok: false, records, error: 'The domain has no DNS record yet' }
  const ok = mine.some((ip) => app.includes(ip) || ip === FALLBACK_A)
  return { ok, records, error: ok ? undefined : 'The domain points somewhere else' }
}

// ── Store domain actions (master admin) ──────────────────────────────────────
export async function listDomains(q: Queryable, storeId: string) {
  return q.query<DomainRow>(`select * from store_domains where store_id = $1 and status <> 'removed' order by kind desc, is_primary desc, created_at`, [storeId])
}

export async function checkDomain(db: Db, domainId: string): Promise<DomainRow> {
  const [d] = await db.query<DomainRow>(`select * from store_domains where id = $1 and kind = 'custom' and status <> 'removed'`, [domainId])
  if (!d) throw new ApiError(404, 'Domain not found')
  let r: { ok: boolean; records: DnsRecord[]; error?: string }
  try {
    r = vercelConfigured() ? await vercelCheck(d.host) : await manualCheck(d.host)
  } catch (e) {
    r = { ok: false, records: d.verification?.records ?? [], error: e instanceof Error ? e.message : 'Check failed' }
  }
  const status = r.ok ? 'active' : d.status === 'active' ? 'error' : 'verifying'
  const [row] = await db.query<DomainRow>(
    `update store_domains set status = $2, verification = $3::jsonb, last_error = $4, last_checked_at = now() where id = $1 returning *`,
    [d.id, status, JSON.stringify({ records: r.records, mode: vercelConfigured() ? 'vercel' : 'manual' }), r.error ?? null])
  if (status === 'active' && d.status !== 'active') await syncUploadOrigins(db) // photo uploads from this domain work at once
  return row
}

// ── Photo uploads from every store address (R2 bucket CORS) ───────────────────
/** Pages that may upload straight to R2: the panels, the platform domain and its sub-domains, local dev, and every working own domain. */
export async function uploadOrigins(q: Queryable): Promise<string[]> {
  const p = platformRoot()
  const app = env.APP_HOST.toLowerCase()
  const base = [`https://${app}`, `https://${p}`, `https://*.${p}`, 'http://app.localhost:3030', 'http://localhost:3030', 'http://*.localhost:3030']
  const own = await q.query<{ host: string }>(`select distinct lower(host) as host from store_domains where kind = 'custom' and status = 'active'`)
  const covered = (h: string) => h === p || h.endsWith(`.${p}`)
  return [...new Set([...base, ...own.filter((r) => !covered(r.host)).map((r) => `https://${r.host}`)])]
}

/** Writes uploadOrigins to the bucket. Never breaks the domain action that called it. */
export async function syncUploadOrigins(q: Queryable) {
  if (!r2Configured()) return
  try { await setR2Cors(await uploadOrigins(q)) } catch (e) { console.warn('[domains] could not update R2 upload origins', e instanceof Error ? e.message : e) }
}

export type DomainActor = { id: string; type: 'master' | 'admin' }
const actorOf = (a: string | DomainActor): DomainActor => (typeof a === 'string' ? { id: a, type: 'master' } : a)

/** A string actor = the master admin (as before); { type: 'admin' } = the store owner from their own panel. */
export async function addDomain(db: Db, storeId: string, raw: string, by: string | DomainActor) {
  const actor = actorOf(by)
  const c = cleanDomain(raw, actor.type === 'master')
  if ('error' in c) throw new ApiError(400, c.error, 'bad_domain', { host: c.error })
  const [{ n }] = await db.query<{ n: number }>(`select count(*)::int as n from store_domains where store_id = $1 and kind = 'custom' and status <> 'removed'`, [storeId])
  if (n >= 5) throw new ApiError(400, 'A store can have up to 5 own domains')
  if (vercelConfigured()) { await vercelAdd(c.host); await vercelPointRoot(c.host) }
  let row: DomainRow
  try {
    ;[row] = await db.query<DomainRow>(`insert into store_domains (store_id, host, kind, status, is_primary) values ($1, $2, 'custom', 'pending', false) returning *`, [storeId, c.host])
  } catch (e) {
    if (isUniqueViolation(e)) throw new ApiError(409, 'This domain is already used by a store', 'duplicate', { host: 'Already used' })
    throw e
  }
  await audit(db, { actorType: actor.type, actorId: actor.id, storeId, action: 'domain.add', targetType: 'domain', targetId: row.id, after: { host: c.host } })
  return checkDomain(db, row.id)
}

/** The main address: used in links, bills and messages. Only an active domain can be main. */
export async function setPrimaryDomain(db: Db, storeId: string, domainId: string, by: string | DomainActor) {
  const actor = actorOf(by)
  await db.tx(async (q) => {
    const [d] = await q.query<DomainRow>(`select * from store_domains where id = $1 and store_id = $2 and status <> 'removed'`, [domainId, storeId])
    if (!d) throw new ApiError(404, 'Domain not found')
    if (d.status !== 'active') throw new ApiError(400, 'Only a working (green) domain can be the main address')
    await q.query('update store_domains set is_primary = (id = $2) where store_id = $1 and status <> $3', [storeId, domainId, 'removed'])
    await audit(q, { actorType: actor.type, actorId: actor.id, storeId, action: 'domain.primary', targetType: 'domain', targetId: domainId, after: { host: d.host } })
  })
}

export async function removeDomain(db: Db, storeId: string, domainId: string, by: string | DomainActor) {
  const actor = actorOf(by)
  const [d] = await db.query<DomainRow>(`select * from store_domains where id = $1 and store_id = $2 and kind = 'custom' and status <> 'removed'`, [domainId, storeId])
  if (!d) throw new ApiError(404, 'Domain not found')
  if (actor.type !== 'master' && rootTwin(d.host)) throw new ApiError(403, 'This domain was set by the platform. Ask the platform team to change it.')
  await db.tx(async (q) => {
    await q.query(`update store_domains set status = 'removed', is_primary = false where id = $1`, [d.id])
    if (d.is_primary) await q.query(`update store_domains set is_primary = true where store_id = $1 and kind = 'subdomain' and status = 'active'`, [storeId])
    await audit(q, { actorType: actor.type, actorId: actor.id, storeId, action: 'domain.remove', targetType: 'domain', targetId: d.id, before: { host: d.host } })
  })
  // The platform's own bare domain stays on Vercel (unclaimed, it sends visitors to the app).
  if (vercelConfigured() && !rootTwin(d.host)) {
    const r = await vercel('DELETE', `/v9/projects/${project()}/domains/${encodeURIComponent(d.host)}`)
    if (r.status !== 200 && r.status !== 404) console.warn('[domains] Vercel remove failed', d.host, vercelError(r.data, String(r.status)))
  }
  if (d.status === 'active') await syncUploadOrigins(db)
}

/** Hourly: re-check domains that are waiting for DNS (and catch working ones that broke). */
export async function recheckDomains(db: Db) {
  const rows = await db.query<{ id: string }>(
    // Waiting ones every hour (for 30 days); working ones once a day.
    `select id from store_domains where kind = 'custom' and status <> 'removed' and (
       (status <> 'active' and created_at > now() - interval '30 days')
       or last_checked_at is null or last_checked_at < now() - interval '1 day')
     order by last_checked_at nulls first limit 20`)
  let checked = 0
  for (const r of rows) { await checkDomain(db, r.id).catch(() => undefined); checked++ }
  return checked
}
