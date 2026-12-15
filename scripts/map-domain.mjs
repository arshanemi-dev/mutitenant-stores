// Maps a domain to a store, end to end, using the saved settings (.env.vercel.local).
//
//   npm run domain:map -- --store blousekart --domain blousekart.com            (shows the plan, changes nothing)
//   npm run domain:map -- --store blousekart --domain blousekart.com --apply    (does it)
//
// What it does:
// 1. Vercel (needs VERCEL_API_TOKEN): adds the domain to the project so it SERVES the site (clears any
//    redirect, e.g. Vercel's default blousekart.com → www), and points the www/bare twin at it with a
//    308 redirect. VERCEL_PROJECT_ID / VERCEL_TEAM_ID may be empty: the script finds the project that
//    serves APP_HOST and prints the IDs to save.
// 2. DNS: on Vercel nameservers (ns1/ns2.vercel-dns.com) Vercel makes the records itself. On any other
//    DNS provider the script prints the exact records to add there.
// 3. Database (DATABASE_URL): adds the domain to the store (Master → Stores → Domains shows it), marks it
//    working when Vercel/DNS agree, and makes it the store's main address. Use --no-primary to keep the
//    current main address, --no-www to skip the twin.
//
// Safe to run again: everything is "make it so", nothing is duplicated.
import { resolveNs, resolve4 } from 'node:dns/promises'
import postgres from 'postgres'

const e = (k, d = '') => (process.env[k] ?? d).trim()
const fail = (msg) => { console.error(`\n✖ ${msg}\n`); process.exit(1) }
const ok = (msg) => console.log(`  ✔ ${msg}`)
let todo = 0 // dry-run steps still to do
const info = (msg) => { todo++; console.log(`  • ${msg}`) }
const warn = (msg) => console.log(`  ! ${msg}`)

// ── Arguments ────────────────────────────────────────────────────────────────
const argv = process.argv.slice(2)
const arg = (name) => { const i = argv.indexOf(`--${name}`); return i >= 0 ? argv[i + 1] : undefined }
const flag = (name) => argv.includes(`--${name}`)
const APPLY = flag('apply')
const slug = (arg('store') ?? '').trim().toLowerCase()
const host = (arg('domain') ?? '').trim().toLowerCase().replace(/^[a-z]+:\/\//, '').replace(/[/?#].*$/, '').replace(/\.$/, '')
if (!slug || !host) fail('Usage: npm run domain:map -- --store <slug> --domain <domain> [--apply] [--no-primary] [--no-www]')
if (!/^(?=.{4,253}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(host)) fail(`"${host}" is not a domain`)

const PLATFORM = e('PLATFORM_DOMAIN').toLowerCase()
const APP_HOST = e('APP_HOST').toLowerCase()
const DB_URL = e('DATABASE_URL')
const TOKEN = e('VERCEL_API_TOKEN')
let PROJECT = e('VERCEL_PROJECT_ID')
let TEAM = e('VERCEL_TEAM_ID')
if (!PLATFORM || !APP_HOST) fail('PLATFORM_DOMAIN and APP_HOST must be set (see .env.vercel.local)')
if (!DB_URL.startsWith('postgres')) fail('DATABASE_URL is missing')
if (host === APP_HOST || (host.endsWith(`.${PLATFORM}`) && host !== `www.${PLATFORM}`)) fail(`${host} is a platform name. Use ${PLATFORM}, www.${PLATFORM} or the seller's own domain.`)

const twoPartTld = /\.(co|net|org|gov|ac|edu|firm|gen|ind)\.[a-z]{2}$/.test(host)
const apex = host.split('.').slice(twoPartTld ? -3 : -2).join('.')
const twin = flag('no-www') ? null : host === apex ? `www.${apex}` : host === `www.${apex}` ? apex : null

console.log(`\n${APPLY ? 'Mapping' : 'Plan (dry run — add --apply to make the changes)'}: ${host} → store "${slug}"${twin ? `  (${twin} redirects to it)` : ''}\n`)

// ── Vercel ───────────────────────────────────────────────────────────────────
async function vercel(method, path, body, team = TEAM) {
  const url = new URL(`https://api.vercel.com${path}`)
  if (team) url.searchParams.set('teamId', team)
  const res = await fetch(url, {
    method, body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(20000),
    headers: { Authorization: `Bearer ${TOKEN}`, ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
  })
  return { status: res.status, data: await res.json().catch(() => ({})) }
}
const vErr = (r) => r.data?.error?.message ?? `HTTP ${r.status}`
const at = (h) => `/v9/projects/${encodeURIComponent(PROJECT)}/domains/${encodeURIComponent(h)}`

/** Finds the project (and team) that serves APP_HOST when the IDs are not saved. */
async function findProject() {
  const who = await vercel('GET', '/v2/user', undefined, '')
  if (who.status !== 200) fail(`Vercel token rejected: ${vErr(who)}. Make a new one at vercel.com/account/tokens`)
  const teams = TEAM ? [TEAM] : ['', ...((await vercel('GET', '/v2/teams', undefined, '')).data.teams ?? []).map((t) => t.id)]
  for (const team of teams) {
    if (PROJECT) {
      const p = await vercel('GET', `/v9/projects/${encodeURIComponent(PROJECT)}`, undefined, team)
      if (p.status === 200) { TEAM = team; PROJECT = p.data.id; return p.data.name }
      continue
    }
    const list = await vercel('GET', '/v9/projects?limit=100', undefined, team)
    for (const p of list.data.projects ?? []) {
      const d = await vercel('GET', `/v9/projects/${p.id}/domains/${encodeURIComponent(APP_HOST)}`, undefined, team)
      if (d.status === 200) { TEAM = team; PROJECT = p.id; return p.name }
    }
  }
  fail(PROJECT ? `Vercel project ${PROJECT} not found with this token${TEAM ? ' and team' : ''}` : `No Vercel project with the domain ${APP_HOST} found for this token`)
}

/** Domain on the project, serving the site (redirect = null) or redirecting to `to`. */
async function ensureDomain(name, to) {
  const cur = await vercel('GET', at(name))
  const want = to ?? null
  if (cur.status === 200 && (cur.data.redirect ?? null) === want) return ok(`Vercel: ${name} ${to ? `already redirects to ${to}` : 'already serves the site'}`)
  const what = cur.status === 404 ? `add ${name}` : `change ${name}`
  const how = to ? ` → redirect 308 to ${to}` : cur.data?.redirect ? ` (stop redirecting to ${cur.data.redirect})` : ''
  if (!APPLY) return info(`Vercel: would ${what}${how}`)
  const r = cur.status === 404
    ? await vercel('POST', `/v10/projects/${encodeURIComponent(PROJECT)}/domains`, { name, ...(to ? { redirect: to, redirectStatusCode: 308 } : {}) })
    : await vercel('PATCH', at(name), { redirect: want, redirectStatusCode: to ? 308 : null })
  if (r.status !== 200) fail(`Vercel: could not ${what}: ${vErr(r)}`)
  ok(`Vercel: ${what}${how}`)
}

/** true when Vercel has the domain verified and its DNS points at Vercel. */
async function vercelReady(name) {
  let d = await vercel('GET', at(name))
  if (d.status !== 200) return { ready: false, txt: [] }
  if (!d.data.verified && APPLY) {
    const v = await vercel('POST', `${at(name)}/verify`)
    if (v.status === 200) d = v
  }
  const cfg = await vercel('GET', `/v6/domains/${encodeURIComponent(name)}/config`)
  return { ready: !!d.data.verified && cfg.data?.misconfigured === false, txt: d.data.verification ?? [], cfg: cfg.data }
}

// ── DNS ──────────────────────────────────────────────────────────────────────
async function dnsReport(cfg) {
  const ns = await resolveNs(apex).catch(() => [])
  const onVercel = ns.some((n) => /vercel-dns\.com$/i.test(n))
  if (onVercel) return ok(`DNS: ${apex} uses Vercel nameservers — records are made by Vercel, nothing to add`)
  const ip = cfg?.recommendedIPv4?.find((x) => x.rank === 1)?.value?.[0] ?? '76.76.21.21'
  const cname = (cfg?.recommendedCNAME?.find((x) => x.rank === 1)?.value ?? 'cname.vercel-dns.com').replace(/\.$/, '')
  warn(`DNS: ${apex} is not on Vercel nameservers (${ns.join(', ') || 'none found'}). Add at your DNS provider:`)
  for (const h of [host, twin].filter(Boolean)) {
    const sub = h === apex ? '@' : h.slice(0, -apex.length - 1)
    console.log(`      ${h === apex ? 'A    ' : 'CNAME'}  ${sub.padEnd(6)} → ${h === apex ? ip : cname}`)
  }
}

/** Without a Vercel token: does the domain resolve to the same place as the app? */
async function dnsPointsHere(name) {
  const [mine, app] = await Promise.all([resolve4(name).catch(() => []), resolve4(APP_HOST).catch(() => [])])
  return mine.length > 0 && mine.some((ip) => app.includes(ip) || ip === '76.76.21.21')
}

// ── Run ──────────────────────────────────────────────────────────────────────
const sql = postgres(DB_URL, { prepare: false, max: 1, max_pipeline: 1, connect_timeout: 15, idle_timeout: 5 })
try {
  const [store] = await sql`select id, slug, name from stores where lower(slug) = ${slug}`
  if (!store) fail(`No store with the slug "${slug}"`)
  const taken = await sql`select s.slug from store_domains d join stores s on s.id = d.store_id
                          where lower(d.host) = any(${[host, ...(twin && (host === PLATFORM || twin === PLATFORM) ? [twin] : [])]}) and d.status <> 'removed' and d.store_id <> ${store.id}`
  if (taken.length) fail(`${host} is already used by the store "${taken[0].slug}". Remove it there first (Master → Stores → Domains).`)

  // 1–2. Vercel + DNS
  let ready = false
  if (TOKEN) {
    const name = await findProject()
    ok(`Vercel project: ${name}`)
    if (!e('VERCEL_PROJECT_ID') || (!e('VERCEL_TEAM_ID') && TEAM)) info(`Save these in .env.vercel.local AND in Vercel → Settings → Environment Variables:  VERCEL_PROJECT_ID=${PROJECT}${TEAM ? `  VERCEL_TEAM_ID=${TEAM}` : ''}`)
    await ensureDomain(host, null) // first, so the twin's redirect never makes a loop
    if (twin) await ensureDomain(twin, host)
    const r = await vercelReady(host)
    await dnsReport(r.cfg)
    for (const t of r.txt) warn(`Vercel asks for a TXT record to prove ownership: ${t.type} ${t.domain} → ${t.value}`)
    ready = r.ready
    ;(ready ? ok : warn)(`Vercel: ${host} ${ready ? 'is verified and its DNS is right' : 'is not ready yet (DNS/verification pending — run again later)'}`)
  } else {
    warn('VERCEL_API_TOKEN is empty: Vercel is not changed. Set the domains by hand in Vercel → Project → Settings → Domains:')
    console.log(`      ${host}  → Connect to an environment: Production (no redirect)`)
    if (twin) console.log(`      ${twin}  → Redirect to ${host} (308 Permanent)`)
    await dnsReport(null)
    ready = await dnsPointsHere(host)
    ;(ready ? ok : warn)(`DNS: ${host} ${ready ? 'points at Vercel' : 'does not point at Vercel yet'}`)
  }

  // 3. Database
  const [row] = await sql`select id, status, is_primary from store_domains where store_id = ${store.id} and lower(host) = ${host} and status <> 'removed'`
  const status = ready ? 'active' : row?.status === 'active' ? 'error' : 'verifying'
  const primary = ready && !flag('no-primary')
  if (row && row.status === status && (row.is_primary || !primary)) {
    ok(`Database: ${host} is already ${status} on store "${store.slug}"${row.is_primary ? ' and is its main address' : ''}`)
  } else if (!APPLY) {
    info(`Database: would ${row ? `update ${host} (now ${row.status}) to` : `add ${host} as`} ${status} on store "${store.slug}"${primary ? ', and make it the main address' : ''}`)
  } else {
    await sql.begin(async (tx) => {
      const verification = { records: [], mode: TOKEN ? 'vercel' : 'manual' }
      const [d] = row
        ? await tx`update store_domains set status = ${status}, last_error = ${ready ? null : 'Waiting for DNS / Vercel'}, last_checked_at = now(), verification = ${tx.json(verification)}
                   where id = ${row.id} returning id`
        : await tx`insert into store_domains (store_id, host, kind, status, is_primary, verification, last_error, last_checked_at)
                   values (${store.id}, ${host}, 'custom', ${status}, false, ${tx.json(verification)}, ${ready ? null : 'Waiting for DNS / Vercel'}, now()) returning id`
      if (primary) await tx`update store_domains set is_primary = (id = ${d.id}) where store_id = ${store.id} and status <> 'removed'`
      await tx`insert into audit_log (actor_type, store_id, action, target_type, target_id, after)
               values ('system', ${store.id}, 'domain.map', 'domain', ${d.id}, ${tx.json({ host, twin, status, primary, by: 'scripts/map-domain.mjs' })})`
    })
    ok(`Database: ${host} is ${status} on store "${store.slug}"${primary ? ' and is its main address' : ''}`)
  }

  // Live check (works once the code with platform-domain support is deployed)
  const res = await fetch(`https://${host}/`, { redirect: 'manual', signal: AbortSignal.timeout(15000) }).catch(() => null)
  const loc = res?.headers.get('location') ?? ''
  if (!res) warn(`Live: https://${host} did not answer`)
  else if (res.status < 300) ok(`Live: https://${host} opens the store (${res.status})`)
  else warn(`Live: https://${host} → ${res.status} ${loc}${loc.includes(APP_HOST) ? '  (the live code is older than this change or the DB row is not active yet — deploy, then run again)' : ''}`)
  console.log(APPLY ? '\nDone.\n' : todo ? '\nNothing changed. Run again with --apply to do it.\n' : '\nAll set: nothing to change.\n')
} finally {
  await sql.end({ timeout: 5 })
}
