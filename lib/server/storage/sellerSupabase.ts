import 'server-only'
import { ApiError } from '../api'
import { getDb } from '../db'
import { decrypt, encrypt } from '../security/crypto'

// The seller's OWN Supabase project (set by the master admin). Photos of that store go to its
// Storage bucket "store-media" (public, so the catalog loads fast), always with a 1 GB limit.
// Only the platform server talks to it, with the project's secret key; the browser only gets a
// one-file, short-lived signed upload link.

export type OwnSupabase = { url: string; secretKey: string; dbUrl?: string }
export const SELLER_BUCKET = 'store-media'
export const SELLER_QUOTA_BYTES = 1024 ** 3 // 1 GB, always

/** "https://abc.supabase.co/" → "https://abc.supabase.co", or null. Only Supabase hosts (no SSRF to other servers). */
export function cleanProjectUrl(raw: string): string | null {
  try {
    const u = new URL(raw.trim())
    if (u.protocol !== 'https:' || !/^[a-z0-9-]+\.supabase\.(co|in)$/.test(u.hostname)) return null
    return `https://${u.hostname}`
  } catch { return null }
}

const auth = (cfg: OwnSupabase): Record<string, string> => ({
  apikey: cfg.secretKey,
  // Old-style keys are JWTs and also go in Authorization; new "sb_secret_…" keys only in apikey.
  ...(cfg.secretKey.startsWith('eyJ') ? { Authorization: `Bearer ${cfg.secretKey}` } : {}),
})
const path = (key: string) => key.split('/').map(encodeURIComponent).join('/')

async function sb(cfg: OwnSupabase, method: string, p: string, body?: BodyInit, headers: Record<string, string> = {}) {
  return fetch(`${cfg.url}/storage/v1${p}`, { method, body, headers: { ...auth(cfg), ...headers }, signal: AbortSignal.timeout(30000) })
}
async function fail(res: Response, what: string): Promise<never> {
  const d = await res.json().catch(() => ({} as any))
  throw new ApiError(502, `Seller's Supabase: ${what} failed (${d.message ?? d.error ?? res.status})`)
}

// ── keys (cached for a minute; changing them in the master panel clears the cache) ──
const cache = new Map<string, { at: number; cfg: OwnSupabase | null }>()
export const forgetOwnSupabase = (storeId: string) => cache.delete(storeId)

export async function ownSupabaseFor(storeId: string): Promise<OwnSupabase> {
  const hit = cache.get(storeId)
  let cfg = hit && Date.now() - hit.at < 60_000 ? hit.cfg : undefined
  if (cfg === undefined) {
    const [s] = await (await getDb()).query<{ own_supabase_enc: string | null }>('select own_supabase_enc from stores where id = $1', [storeId])
    cfg = s?.own_supabase_enc ? (JSON.parse(decrypt(s.own_supabase_enc)) as OwnSupabase) : null
    cache.set(storeId, { at: Date.now(), cfg })
  }
  if (!cfg) throw new ApiError(503, 'This store’s own Supabase is not connected. Please contact the platform team.', 'OWN_SUPABASE_MISSING')
  return cfg
}
export const sealOwnSupabase = (cfg: OwnSupabase) => encrypt(JSON.stringify(cfg))
export function openOwnSupabase(enc: string | null): OwnSupabase | null {
  try { return enc ? (JSON.parse(decrypt(enc)) as OwnSupabase) : null } catch { return null }
}

// ── file operations ──────────────────────────────────────────────────────────
export const sellerPublicUrl = (cfg: OwnSupabase, key: string) => `${cfg.url}/storage/v1/object/public/${SELLER_BUCKET}/${path(key)}`

export async function sellerPut(cfg: OwnSupabase, key: string, bytes: Uint8Array, contentType: string) {
  const res = await sb(cfg, 'POST', `/object/${SELLER_BUCKET}/${path(key)}`, new Uint8Array(bytes), {
    'Content-Type': contentType, 'x-upsert': 'true', 'cache-control': 'max-age=31536000',
  })
  if (!res.ok) await fail(res, 'saving a photo')
}

export async function sellerGet(cfg: OwnSupabase, key: string): Promise<Buffer> {
  const res = await sb(cfg, 'GET', `/object/${SELLER_BUCKET}/${path(key)}`)
  if (!res.ok) await fail(res, 'reading a photo')
  return Buffer.from(await res.arrayBuffer())
}

export async function sellerDelete(cfg: OwnSupabase, keys: string[]) {
  if (!keys.length) return
  const res = await sb(cfg, 'DELETE', `/object/${SELLER_BUCKET}`, JSON.stringify({ prefixes: keys }), { 'Content-Type': 'application/json' })
  if (!res.ok) await fail(res, 'deleting photos')
}

/** A one-file upload link for the browser (PUT the file to it, with its Content-Type). */
export async function sellerSignUpload(cfg: OwnSupabase, key: string): Promise<string> {
  const res = await sb(cfg, 'POST', `/object/upload/sign/${SELLER_BUCKET}/${path(key)}`, undefined, { 'x-upsert': 'true' })
  if (!res.ok) await fail(res, 'preparing the upload')
  const d = (await res.json()) as { url?: string }
  if (!d.url) throw new ApiError(502, "Seller's Supabase gave no upload link")
  return `${cfg.url}/storage/v1${d.url}`
}

// ── connect / test (master admin) ────────────────────────────────────────────
async function ensureBucket(cfg: OwnSupabase) {
  const got = await sb(cfg, 'GET', `/bucket/${SELLER_BUCKET}`)
  if (got.status === 401 || got.status === 403) throw new ApiError(400, 'The secret key was not accepted. Use the service_role / secret key, not the anon or publishable key.', 'bad_key', { secretKey: 'Not accepted' })
  if (got.ok) {
    const b = await got.json()
    if (!b.public) {
      const up = await sb(cfg, 'PUT', `/bucket/${SELLER_BUCKET}`, JSON.stringify({ public: true }), { 'Content-Type': 'application/json' })
      if (!up.ok) await fail(up, 'making the bucket public')
    }
    return 'found'
  }
  const made = await sb(cfg, 'POST', '/bucket', JSON.stringify({
    id: SELLER_BUCKET, name: SELLER_BUCKET, public: true, file_size_limit: 31457280,
    allowed_mime_types: ['image/webp', 'image/jpeg', 'image/png', 'image/avif', 'image/heic', 'image/heif'],
  }), { 'Content-Type': 'application/json' })
  if (!made.ok) await fail(made, 'creating the bucket')
  return 'created'
}

/** Checks the keys end to end: bucket ready, a test file can be saved, read and deleted. Optional DB URL: can connect. */
export async function testOwnSupabase(cfg: OwnSupabase): Promise<{ bucket: 'found' | 'created'; database: 'ok' | 'not_given' }> {
  let bucket: 'found' | 'created'
  try { bucket = await ensureBucket(cfg) } catch (e) {
    if (e instanceof ApiError) throw e
    throw new ApiError(400, 'Could not reach this Supabase project. Check the project URL.', 'unreachable', { url: 'Not reachable' })
  }
  const key = `_platform-check/${Date.now()}.txt`
  await sellerPut(cfg, key, new TextEncoder().encode('ok'), 'text/plain').catch(() => { throw new ApiError(400, 'The bucket exists but a test file could not be saved. Check the key has full Storage rights.') })
  await sellerDelete(cfg, [key]).catch(() => undefined)
  if (!cfg.dbUrl) return { bucket, database: 'not_given' }
  const { default: postgres } = await import('postgres')
  const sql = postgres(cfg.dbUrl, { ssl: 'require', prepare: false, max: 1, connect_timeout: 10, onnotice: () => {} })
  try { await sql`select 1` } catch (e) {
    throw new ApiError(400, `The database URL did not connect: ${e instanceof Error ? e.message.replace(/postgres(ql)?:\/\/\S+/g, '[hidden]') : 'error'}`, 'bad_db', { dbUrl: 'Did not connect' })
  } finally { await sql.end({ timeout: 2 }).catch(() => undefined) }
  return { bucket, database: 'ok' }
}
