import 'server-only'
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'
import type { S3Client } from '@aws-sdk/client-s3'
import { ApiError } from '../api'
import { env } from '../env'
import type { StoreRow } from '../repos/stores'
import { ownSupabaseFor, sellerDelete, sellerGet, sellerPublicUrl, sellerPut, sellerSignUpload, SELLER_BUCKET } from './sellerSupabase'

// Where a file lives (plans/12-storage-and-quotas.md). Each storage_objects row records its
// provider, so a file is always read and deleted where it was written, even after the master
// admin switches the store to another storage.
//
//   local  → disk under STORAGE_DIR (own storage, 1 GB limit)   served at /media/{key}
//   r2     → Cloudflare R2 bucket R2_BUCKET (paid storage)       served at R2_PUBLIC_URL/{key} or /media/r2/{key}
//   supabase → the SELLER'S OWN Supabase Storage (bucket store-media, always 1 GB), served from that project's
//              public URL. Keys start with the store id ({storeId}/images|logo|raw/…), which finds the project keys.
//
// R2 keys always start with the store owner's user id:
//   {adminUserId}/{storeId}/images/{imageId}-{width}.webp
//   {adminUserId}/{storeId}/logo/{id}-512.webp

export type Provider = 'local' | 'r2' | 'supabase'
export type StoredFile = { provider: Provider; key: string }

export const r2Configured = () => Boolean(env.R2_ACCOUNT_ID && env.R2_ACCESS_KEY_ID && env.R2_SECRET_ACCESS_KEY && env.R2_BUCKET)

/** The provider for NEW files of this store, from the master admin's storage setting. */
export function providerForStore(store: Pick<StoreRow, 'storage_mode'>): Provider {
  if (store.storage_mode === 'own_supabase') return 'supabase'
  // On a host with no lasting disk (Vercel) every store keeps its photos in R2; the store's storage
  // setting then only decides its space limit (own = 1 GB, paid = what the master sets).
  if (store.storage_mode !== 'r2' && env.FILES_ON_R2 !== 'true') return 'local'
  if (!r2Configured()) throw new ApiError(503, 'Cloud storage is not set up on the server yet. Please contact the platform team.', 'R2_NOT_CONFIGURED')
  return 'r2'
}

export function imageKey(provider: Provider, store: Pick<StoreRow, 'id' | 'admin_id'>, imageId: string, width: number) {
  if (provider === 'supabase') return `${store.id}/images/${imageId}-${width}.webp`
  return provider === 'r2' ? `${store.admin_id}/${store.id}/images/${imageId}-${width}.webp` : `p/${store.id}/${imageId}-${width}.webp`
}

export function heroKey(provider: Provider, store: Pick<StoreRow, 'id' | 'admin_id'>, id: string, width: number) {
  if (provider === 'supabase') return `${store.id}/hero/${id}-${width}.webp`
  return provider === 'r2' ? `${store.admin_id}/${store.id}/hero/${id}-${width}.webp` : `h/${store.id}/${id}-${width}.webp`
}

export function logoKey(provider: Provider, store: Pick<StoreRow, 'id' | 'admin_id'>, id: string) {
  if (provider === 'supabase') return `${store.id}/logo/${id}-512.webp`
  return provider === 'r2' ? `${store.admin_id}/${store.id}/logo/${id}-512.webp` : `l/${store.id}/${id}-512.webp`
}

/** Only keys this app makes are ever served or read back. */
export const LOCAL_KEY = /^(p|l|h)\/[0-9a-f-]{36}\/[0-9a-f-]{36}-\d{3,4}\.webp$/
export const R2_KEY = /^[0-9a-f-]{36}\/[0-9a-f-]{36}\/(images|logo|hero)\/[0-9a-f-]{36}-\d{3,4}\.webp$/
export const SUPABASE_KEY = /^[0-9a-f-]{36}\/(images|logo|hero)\/[0-9a-f-]{36}-\d{3,4}\.webp$/
/** Where the browser puts the original upload before it is processed. */
export const rawKey = (provider: Provider, storeId: string, id: string) => (provider === 'supabase' ? `${storeId}/raw/${id}` : `raw/${storeId}/${id}`)
const storeOf = (key: string) => key.split('/')[0]
const SELLER_PUBLIC = new RegExp(`^https://[a-z0-9-]+\\.supabase\\.(?:co|in)/storage/v1/object/public/${SELLER_BUCKET}/(.+)$`)

const publicBase = () => (env.R2_PUBLIC_URL ? env.R2_PUBLIC_URL.replace(/\/+$/, '') : '')

/** The public address of a stored photo (async: a seller's Supabase needs its project URL). */
export async function fileUrl(f: StoredFile): Promise<string> {
  if (f.provider === 'supabase') return sellerPublicUrl(await ownSupabaseFor(storeOf(f.key)), f.key)
  return mediaUrl(f.provider, f.key)
}

export function mediaUrl(provider: Exclude<Provider, 'supabase'>, key: string) {
  if (provider === 'local') return `/media/${key}`
  return publicBase() ? `${publicBase()}/${key}` : `/media/r2/${key}`
}

/** The reverse of mediaUrl, for reading a saved URL (e.g. the logo for the bill PDF). */
export function fileFromUrl(url: string): StoredFile | null {
  const seller = SELLER_PUBLIC.exec(url)
  if (seller) { const key = decodeURIComponent(seller[1]); return SUPABASE_KEY.test(key) ? { provider: 'supabase', key } : null }
  if (url.startsWith('/media/r2/')) { const key = url.slice('/media/r2/'.length); return R2_KEY.test(key) ? { provider: 'r2', key } : null }
  if (publicBase() && url.startsWith(`${publicBase()}/`)) { const key = url.slice(publicBase().length + 1); return R2_KEY.test(key) ? { provider: 'r2', key } : null }
  if (url.startsWith('/media/')) { const key = url.slice('/media/'.length); return LOCAL_KEY.test(key) ? { provider: 'local', key } : null }
  return null
}

// ── local disk ───────────────────────────────────────────────────────────────
// Uploads live outside the code, so tell the bundler not to trace this folder into the build.
const root = () => path.resolve(/*turbopackIgnore: true*/ process.cwd(), env.STORAGE_DIR)

function fileFor(key: string) {
  if (!/^[a-z0-9][a-z0-9/_.-]*$/i.test(key) || key.includes('..')) throw new ApiError(400, 'Bad file name')
  const full = path.resolve(/*turbopackIgnore: true*/ root(), key)
  if (!full.startsWith(root() + path.sep)) throw new ApiError(400, 'Bad file name')
  return full
}

// ── Cloudflare R2 (S3 API) ───────────────────────────────────────────────────
const g = globalThis as unknown as { __mtsR2?: Promise<S3Client> }
function r2(): Promise<S3Client> {
  if (!r2Configured()) throw new ApiError(503, 'Cloud storage is not set up on the server yet.', 'R2_NOT_CONFIGURED')
  g.__mtsR2 ??= import('@aws-sdk/client-s3').then(({ S3Client }) => new S3Client({
    region: 'auto', // R2 ignores it; the SDK needs one
    endpoint: env.R2_ENDPOINT || `https://${env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com`,
    credentials: { accessKeyId: env.R2_ACCESS_KEY_ID!, secretAccessKey: env.R2_SECRET_ACCESS_KEY! },
    // R2 doesn't accept every checksum type newer SDKs send by default.
    forcePathStyle: true, // https://{account}.r2.cloudflarestorage.com/{bucket}/{key} — one origin for the browser upload rules
    requestChecksumCalculation: 'WHEN_REQUIRED',
    responseChecksumValidation: 'WHEN_REQUIRED',
  }))
  return g.__mtsR2
}

/**
 * The bucket's browser rules (CORS): which pages may upload (PUT) to R2 directly. Without the page's
 * origin here the browser blocks the upload and the seller sees "Upload failed. Check your internet…".
 */
export async function setR2Cors(origins: string[]) {
  const { PutBucketCorsCommand } = await import('@aws-sdk/client-s3')
  await (await r2()).send(new PutBucketCorsCommand({
    Bucket: env.R2_BUCKET,
    CORSConfiguration: { CORSRules: [{ AllowedOrigins: origins, AllowedMethods: ['PUT', 'GET', 'HEAD'], AllowedHeaders: ['content-type'], MaxAgeSeconds: 3600 }] },
  }))
}

// ── the three operations ─────────────────────────────────────────────────────
/** A short-lived link the browser uses to upload one file straight to R2 (skips Vercel's 4.5 MB request limit). */
export async function presignUpload(key: string, contentType: string, seconds = 900, provider: Provider = 'r2') {
  if (provider === 'supabase') return sellerSignUpload(await ownSupabaseFor(storeOf(key)), key)
  const [{ PutObjectCommand }, { getSignedUrl }] = await Promise.all([import('@aws-sdk/client-s3'), import('@aws-sdk/s3-request-presigner')])
  return getSignedUrl(await r2(), new PutObjectCommand({ Bucket: env.R2_BUCKET, Key: key, ContentType: contentType }), { expiresIn: seconds, signableHeaders: new Set(['content-type']) })
}

export async function putFile(f: StoredFile, bytes: Buffer | Uint8Array, contentType = 'image/webp') {
  if (f.provider === 'local') {
    const file = fileFor(f.key)
    await mkdir(path.dirname(file), { recursive: true })
    await writeFile(file, bytes)
    return
  }
  if (f.provider === 'supabase') return sellerPut(await ownSupabaseFor(storeOf(f.key)), f.key, bytes, contentType)
  const { PutObjectCommand } = await import('@aws-sdk/client-s3')
  await (await r2()).send(new PutObjectCommand({
    Bucket: env.R2_BUCKET, Key: f.key, Body: bytes, ContentType: contentType,
    // File names never change (a new photo gets a new id), so browsers and CDNs may keep them for a year.
    CacheControl: 'public, max-age=31536000, immutable',
  }))
}

export async function getFile(f: StoredFile): Promise<Buffer> {
  if (f.provider === 'local') return readFile(fileFor(f.key))
  if (f.provider === 'supabase') return sellerGet(await ownSupabaseFor(storeOf(f.key)), f.key)
  const { GetObjectCommand } = await import('@aws-sdk/client-s3')
  const res = await (await r2()).send(new GetObjectCommand({ Bucket: env.R2_BUCKET, Key: f.key }))
  if (!res.Body) throw new Error('Empty file')
  return Buffer.from(await res.Body.transformToByteArray())
}

export async function deleteFile(f: StoredFile) {
  if (f.provider === 'local') return rm(fileFor(f.key), { force: true })
  if (f.provider === 'supabase') return sellerDelete(await ownSupabaseFor(storeOf(f.key)), [f.key])
  const { DeleteObjectCommand } = await import('@aws-sdk/client-s3')
  await (await r2()).send(new DeleteObjectCommand({ Bucket: env.R2_BUCKET, Key: f.key }))
}

/** Best-effort clean-up (rows are already marked deleted; a leftover file is harmless). */
export const deleteFiles = (files: StoredFile[]) => Promise.all(files.map((f) => deleteFile(f).catch((e) => console.warn('[storage] delete failed', f.provider, f.key, e?.message))))

/** Rows from storage_objects → files. */
export const asFiles = (rows: Array<{ provider: string; object_key: string }>): StoredFile[] =>
  rows.filter((r) => r.provider === 'local' || r.provider === 'r2' || r.provider === 'supabase').map((r) => ({ provider: r.provider as Provider, key: r.object_key }))
