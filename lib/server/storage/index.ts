import 'server-only'
import sharp from 'sharp'
import { ApiError } from '../api'
import type { Db, Queryable } from '../db'
import { lockStore } from '../repos/subscriptions'
import type { StoreRow } from '../repos/stores'
import { asFiles, deleteFiles, fileFromUrl, fileUrl, getFile, heroKey, imageKey, logoKey, presignUpload, providerForStore, putFile, rawKey, type Provider, type StoredFile } from './providers'

// Files (plans/12-storage-and-quotas.md). Every stored file is a row in storage_objects, so a
// store's usage is one SUM. Where a NEW file goes follows the store's storage setting from the
// master panel: own storage (local disk) or Cloudflare R2 — see ./providers.ts.

export { asFiles, deleteFiles, getFile, mediaUrl, r2Configured } from './providers'
export type { StoredFile } from './providers'

export const MAX_UPLOAD_BYTES = 30 * 1024 * 1024
export const MAX_PHOTOS = 5
export const IMAGE_WIDTHS = [400, 1000, 2000] as const
export const ACCEPTED_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/avif', 'image/heic', 'image/heif']

/** For the bill PDF: a saved image URL as PNG bytes (jsPDF can't read WebP). */
export async function readMedia(url: string, as: 'png'): Promise<Uint8Array> {
  const f = fileFromUrl(url)
  if (!f) throw new Error('Not a media URL')
  return new Uint8Array(await sharp(await getFile(f)).resize(256, 256, { fit: 'inside' }).toFormat(as).toBuffer())
}

// ── Quota ─────────────────────────────────────────────────────────────────────
export async function storageUsage(q: Queryable, store: Pick<StoreRow, 'id' | 'storage_quota_bytes'>, exceptId?: string) {
  const [{ used }] = await q.query<{ used: number }>(
    `select coalesce(sum(bytes), 0)::bigint as used from storage_objects
     where store_id = $1 and id <> coalesce($2::uuid, gen_random_uuid())
       and (status = 'stored' or (status = 'reserved' and reserved_until > now()))`, [store.id, exceptId ?? null])
  return { usedBytes: Number(used), quotaBytes: Number(store.storage_quota_bytes) }
}

const gb = (b: number) => `${(b / 1024 ** 3).toFixed(b < 1024 ** 3 ? 2 : 1)} GB`

function assertQuota(u: { usedBytes: number; quotaBytes: number }, adding: number) {
  if (u.usedBytes + adding > u.quotaBytes) {
    throw new ApiError(413, `Storage is full (${gb(u.usedBytes)} of ${gb(u.quotaBytes)} used). Delete old photos or ask the platform for more space.`, 'QUOTA')
  }
}

// ── Galleries ─────────────────────────────────────────────────────────────────
/** A gallery is a level-1 value (a colour) of the product, or the product itself when it has no levels. */
async function checkGallery(q: Queryable, storeId: string, productId: string, galleryId: string) {
  const [p] = await q.query<{ id: string; nodes: number }>(
    `select id, (select count(*)::int from product_nodes n where n.product_id = p.id) as nodes from products p where store_id = $1 and id = $2`, [storeId, productId])
  if (!p) throw new ApiError(404, 'Product not found')
  if (galleryId === productId) {
    if (p.nodes > 0) throw new ApiError(400, 'Add photos to each colour of this product')
    return
  }
  const [n] = await q.query('select id from product_nodes where store_id = $1 and product_id = $2 and id = $3 and depth = 1', [storeId, productId, galleryId])
  if (!n) throw new ApiError(400, 'Photos can only be added to the first level (colours). Save the product first.')
}

// ── Upload: ticket → PUT bytes (processed at once) ──────────────────────────────
export type UploadKind = 'product_image' | 'logo' | 'hero'

/** routeBase: where step 2 goes — the seller panel (default) or the master panel. */
export async function createUploadTicket(db: Db, store: StoreRow, t: { kind: UploadKind; productId?: string; galleryId?: string; bytes: number; contentType: string }, routeBase = `/api/admin/${store.slug}/uploads`) {
  if (t.bytes <= 0 || t.bytes > MAX_UPLOAD_BYTES) throw new ApiError(413, 'Each photo can be at most 30 MB')
  if (!ACCEPTED_TYPES.includes(t.contentType.toLowerCase())) throw new ApiError(415, 'Use a JPG, PNG, WebP or HEIC photo')
  const provider = providerForStore(store) // stops here if the store is set to cloud storage the server can't reach
  const ticket = await db.tx(async (q) => {
    await lockStore(q, store.id)
    if (t.kind === 'product_image') {
      if (!t.productId || !t.galleryId) throw new ApiError(400, 'Missing product')
      await checkGallery(q, store.id, t.productId, t.galleryId)
      const [{ n }] = await q.query<{ n: number }>(
        `select ((select count(*) from product_images where store_id = $1 and gallery_id = $2) +
                 (select count(*) from storage_objects where store_id = $1 and status = 'reserved' and reserved_until > now() and meta->>'galleryId' = $2::text))::int as n`,
        [store.id, t.galleryId])
      if (n >= MAX_PHOTOS) throw new ApiError(409, `Only ${MAX_PHOTOS} photos per colour. Delete one to add another.`, 'PHOTO_LIMIT')
    }
    assertQuota(await storageUsage(q, store), t.bytes)
    const [row] = await q.query<{ id: string }>(
      `insert into storage_objects (store_id, provider, object_key, bytes, kind, status, reserved_until, meta)
       values ($1, $4, 'pending', $2, 'raw_upload', 'reserved', now() + interval '15 minutes', $3::jsonb) returning id`,
      [store.id, t.bytes, JSON.stringify({ kind: t.kind, productId: t.productId ?? null, galleryId: t.galleryId ?? null, contentType: t.contentType }), provider])
    const key = rawKey(provider, store.id, row.id)
    await q.query('update storage_objects set object_key = $2 where id = $1', [row.id, key])
    return { id: row.id, key }
  })
  const route = `${routeBase}/${ticket.id}`
  // R2: the browser PUTs the file straight to the bucket, then asks the server to finish (confirmUrl).
  // Own disk: the browser PUTs the file to this app, which finishes at once.
  if (provider !== 'local') return { id: ticket.id, uploadUrl: await presignUpload(ticket.key, t.contentType, 900, provider), method: 'PUT' as const, confirmUrl: route }
  return { id: ticket.id, uploadUrl: route, method: 'PUT' as const, confirmUrl: null }
}

/** Reads the request body but stops as soon as it is bigger than the ticket said. */
export async function readLimited(body: ReadableStream<Uint8Array> | null, max: number): Promise<Buffer> {
  if (!body) throw new ApiError(400, 'No file sent')
  const reader = body.getReader()
  const chunks: Uint8Array[] = []
  let size = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    size += value.byteLength
    if (size > max) {
      await reader.cancel()
      throw new ApiError(413, 'The file is bigger than allowed')
    }
    chunks.push(value)
  }
  return Buffer.concat(chunks)
}

async function toWebpVariants(input: Buffer, widths: readonly number[]) {
  let meta: { format?: string }
  try {
    meta = await sharp(input, { failOn: 'error', limitInputPixels: 120_000_000 }).metadata()
  } catch {
    throw new ApiError(415, 'This file is not a photo we can read. Use JPG, PNG or WebP.')
  }
  if (!meta.format || !['jpeg', 'png', 'webp', 'avif', 'heif', 'tiff', 'gif'].includes(meta.format)) {
    throw new ApiError(415, 'Use a JPG, PNG or WebP photo')
  }
  // .rotate() applies the camera orientation; sharp drops EXIF/GPS by default.
  const base = sharp(input, { failOn: 'error', limitInputPixels: 120_000_000 }).rotate()
  const out: Array<{ width: number; data: Buffer; w: number; h: number }> = []
  try {
    for (const w of widths) {
      const r = await base.clone().resize({ width: w, withoutEnlargement: true }).webp({ quality: 80, effort: 4 }).toBuffer({ resolveWithObject: true })
      out.push({ width: w, data: r.data, w: r.info.width, h: r.info.height })
    }
  } catch {
    throw new ApiError(415, meta.format === 'heif' ? 'HEIC photos are not supported on this server yet. Please send a JPG.' : 'We could not read this photo')
  }
  return out
}

async function liveTicket(db: Db, store: StoreRow, ticketId: string) {
  const [t] = await db.query<{ id: string; bytes: number; object_key: string; provider: string; meta: any }>(
    `select id, bytes, object_key, provider, meta from storage_objects
     where id = $1 and store_id = $2 and kind = 'raw_upload' and status = 'reserved' and reserved_until > now()`, [ticketId, store.id])
  if (!t) throw new ApiError(410, 'This upload expired. Please try again.')
  return t
}

/** Own-disk upload: the file comes in the request body. */
export async function receiveUpload(db: Db, store: StoreRow, ticketId: string, body: ReadableStream<Uint8Array> | null) {
  const t = await liveTicket(db, store, ticketId)
  if (t.provider !== 'local') throw new ApiError(400, 'Upload this file to the storage link instead')
  return finishUpload(db, store, t, await readLimited(body, Number(t.bytes) + 1024))
}

/** R2 upload: the browser already put the file in the bucket; read it back, make the WebP sizes, drop the original. */
export async function confirmUpload(db: Db, store: StoreRow, ticketId: string) {
  const t = await liveTicket(db, store, ticketId)
  if (t.provider !== 'r2' && t.provider !== 'supabase') throw new ApiError(400, 'Nothing to confirm for this upload')
  const raw: StoredFile = { provider: t.provider as Provider, key: t.object_key }
  let bytes: Buffer
  try { bytes = await getFile(raw) } catch { throw new ApiError(400, 'The photo did not reach storage. Please try again.') }
  try {
    if (bytes.byteLength > Number(t.bytes) + 1024) throw new ApiError(413, 'The file is bigger than allowed')
    return await finishUpload(db, store, t, bytes)
  } finally {
    await deleteFiles([raw])
  }
}

async function finishUpload(db: Db, store: StoreRow, t: { id: string; meta: any }, raw: Buffer) {
  const ticketId = t.id
  try {
    if (t.meta.kind === 'logo') return { logo: await saveLogo(db, store, raw) }
    if (t.meta.kind === 'hero') return { hero: await saveHero(db, store, raw) }
    return { image: await saveProductImage(db, store, { productId: t.meta.productId, galleryId: t.meta.galleryId, input: raw, ticketId }) }
  } finally {
    await db.query(`update storage_objects set status = 'deleted' where id = $1`, [ticketId])
  }
}

export async function saveProductImage(db: Db, store: StoreRow, o: { productId: string; galleryId: string; input: Buffer; ticketId?: string; alt?: string }) {
  const variants = await toWebpVariants(o.input, IMAGE_WIDTHS)
  const total = variants.reduce((s, v) => s + v.data.byteLength, 0)
  const imageId = crypto.randomUUID()
  const provider = providerForStore(store)
  const files: StoredFile[] = variants.map((v) => ({ provider, key: imageKey(provider, store, imageId, v.width) }))
  const links = await Promise.all(files.map(fileUrl))
  try {
    await Promise.all(variants.map((v, i) => putFile(files[i], v.data)))
  } catch (e) {
    await deleteFiles(files)
    if (e instanceof ApiError) throw e
    console.error('[storage] upload failed', provider, e)
    throw new ApiError(502, 'Could not save the photo to storage. Please try again.')
  }
  try {
    return await db.tx(async (q) => {
      await lockStore(q, store.id)
      await checkGallery(q, store.id, o.productId, o.galleryId)
      const [{ n }] = await q.query<{ n: number }>('select count(*)::int as n from product_images where store_id = $1 and gallery_id = $2', [store.id, o.galleryId])
      if (n >= MAX_PHOTOS) throw new ApiError(409, `Only ${MAX_PHOTOS} photos per colour.`, 'PHOTO_LIMIT')
      assertQuota(await storageUsage(q, store, o.ticketId), total)
      const ids: string[] = []
      for (const [i, v] of variants.entries()) {
        const [r] = await q.query<{ id: string }>(
          `insert into storage_objects (store_id, provider, object_key, bytes, kind, status, meta) values ($1, $2, $3, $4, 'product_image', 'stored', $5::jsonb) returning id`,
          [store.id, provider, files[i].key, v.data.byteLength, JSON.stringify({ imageId, width: v.width })])
        ids.push(r.id)
      }
      const urls = Object.fromEntries(variants.map((v, i) => [String(v.width), links[i]]))
      const largest = variants[variants.length - 1]
      const [img] = await q.query<any>(
        `insert into product_images (id, store_id, product_id, gallery_id, storage_object_ids, variants, width, height, bytes, alt, position)
         values ($1, $2, $3, $4, $5::uuid[], $6::jsonb, $7, $8, $9, $10, $11)
         returning id, gallery_id as "galleryId", position, variants, alt, width, height`,
        [imageId, store.id, o.productId, o.galleryId, `{${ids.join(',')}}`, JSON.stringify(urls), largest.w, largest.h, total, o.alt ?? null, n])
      return img
    })
  } catch (e) {
    await deleteFiles(files)
    throw e
  }
}

export async function deleteProductImage(db: Db, storeId: string, imageId: string) {
  const files = await db.tx(async (q) => {
    const [img] = await q.query<{ gallery_id: string; storage_object_ids: string[] }>(
      'delete from product_images where store_id = $1 and id = $2 returning gallery_id, storage_object_ids', [storeId, imageId])
    if (!img) throw new ApiError(404, 'Photo not found')
    const files = await releaseImageObjects(q, storeId, img.storage_object_ids)
    // Close the gap so positions stay 0..n-1 (the first photo is the cover).
    const rest = await q.query<{ id: string }>('select id from product_images where store_id = $1 and gallery_id = $2 order by position', [storeId, img.gallery_id])
    for (const [i, r] of rest.entries()) await q.query('update product_images set position = $2 where id = $1', [r.id, i])
    return files
  })
  await deleteFiles(files)
}

/** New order for one gallery. The list must hold exactly that gallery's photos. */
export async function reorderImages(db: Db, storeId: string, galleryId: string, orderedIds: string[]) {
  await db.tx(async (q) => {
    const rows = await q.query<{ id: string }>('select id from product_images where store_id = $1 and gallery_id = $2 for update', [storeId, galleryId])
    const have = new Set(rows.map((r) => r.id))
    if (orderedIds.length !== have.size || orderedIds.some((id) => !have.has(id))) throw new ApiError(409, 'The photos changed. Reload and try again.')
    // The (gallery, position) unique check is deferred to commit, so swaps are fine.
    for (const [i, id] of orderedIds.entries()) await q.query('update product_images set position = $2 where id = $1', [id, i])
  })
}

const toPgUuids = (ids: string[] | string) => (Array.isArray(ids) ? `{${ids.join(',')}}` : ids)

/**
 * Photo files whose product_images rows were just deleted: mark them deleted and return them for
 * removal from storage — unless another photo still uses them. A product copied from another
 * shares the original's photo files, so deleting one copy must never break the other.
 * Call AFTER deleting the product_images rows.
 */
export async function releaseImageObjects(q: Queryable, storeId: string, objectIds: Array<string[] | string> | string): Promise<StoredFile[]> {
  const ids = ([] as string[]).concat(...(Array.isArray(objectIds) ? objectIds : [objectIds]).map((x) =>
    Array.isArray(x) ? x : String(x).replace(/[{}]/g, '').split(',').filter(Boolean)))
  if (!ids.length) return []
  return asFiles(await q.query<{ provider: string; object_key: string }>(
    `update storage_objects so set status = 'deleted'
     where so.store_id = $1 and so.status = 'stored' and so.id = any($2::uuid[])
       and not exists (select 1 from product_images pi where pi.store_id = $1 and so.id = any(pi.storage_object_ids))
     returning so.provider, so.object_key`, [storeId, toPgUuids(ids)]))
}

// ── Logo ──────────────────────────────────────────────────────────────────────
export async function saveLogo(db: Db, store: StoreRow, input: Buffer) {
  const variants = await toWebpVariants(input, [512])
  const id = crypto.randomUUID()
  const provider = providerForStore(store)
  const file: StoredFile = { provider, key: logoKey(provider, store, id) }
  try {
    await putFile(file, variants[0].data)
  } catch (e) {
    console.error('[storage] logo upload failed', provider, e)
    throw new ApiError(502, 'Could not save the logo to storage. Please try again.')
  }
  const url = await fileUrl(file)
  const old = await db.tx(async (q) => {
    await lockStore(q, store.id)
    assertQuota(await storageUsage(q, store), variants[0].data.byteLength)
    const [obj] = await q.query<{ id: string }>(
      `insert into storage_objects (store_id, provider, object_key, bytes, kind, status) values ($1, $2, $3, $4, 'logo', 'stored') returning id`,
      [store.id, provider, file.key, variants[0].data.byteLength])
    const prev = await q.query<{ provider: string; object_key: string }>(
      `update storage_objects set status = 'deleted' where store_id = $1 and kind = 'logo' and status = 'stored' and id <> $2 returning provider, object_key`, [store.id, obj.id])
    await q.query(
      `insert into store_settings (store_id, profile) values ($1, jsonb_build_object('logoUrl', $2::text))
       on conflict (store_id) do update set profile = store_settings.profile || jsonb_build_object('logoUrl', $2::text)`, [store.id, url])
    return asFiles(prev)
  }).catch(async (e) => { await deleteFiles([file]); throw e })
  await deleteFiles(old)
  return { url }
}

export async function removeLogo(db: Db, storeId: string) {
  const old = await db.tx(async (q) => {
    const prev = await q.query<{ provider: string; object_key: string }>(`update storage_objects set status = 'deleted' where store_id = $1 and kind = 'logo' and status = 'stored' returning provider, object_key`, [storeId])
    await q.query(`update store_settings set profile = profile - 'logoUrl' where store_id = $1`, [storeId])
    return asFiles(prev)
  })
  await deleteFiles(old)
}

// ── Hero (home page banner) ───────────────────────────────────────────────────
const HERO_WIDTHS = [1000, 2000] as const

/** Wide banner photo for the store home page: 1000 px for phones, 2000 px for big screens. Replaces the old one. */
export async function saveHero(db: Db, store: StoreRow, input: Buffer) {
  const variants = await toWebpVariants(input, HERO_WIDTHS)
  const id = crypto.randomUUID()
  const provider = providerForStore(store)
  const files: StoredFile[] = variants.map((v) => ({ provider, key: heroKey(provider, store, id, v.width) }))
  try {
    await Promise.all(variants.map((v, i) => putFile(files[i], v.data)))
  } catch (e) {
    console.error('[storage] hero upload failed', provider, e)
    await deleteFiles(files)
    throw new ApiError(502, 'Could not save the photo to storage. Please try again.')
  }
  const [small, large] = await Promise.all(files.map((f) => fileUrl(f)))
  const total = variants.reduce((s, v) => s + v.data.byteLength, 0)
  const old = await db.tx(async (q) => {
    await lockStore(q, store.id)
    assertQuota(await storageUsage(q, store), total)
    const ids: string[] = []
    for (const [i, f] of files.entries()) {
      const [obj] = await q.query<{ id: string }>(
        `insert into storage_objects (store_id, provider, object_key, bytes, kind, status) values ($1, $2, $3, $4, 'hero', 'stored') returning id`,
        [store.id, provider, f.key, variants[i].data.byteLength])
      ids.push(obj.id)
    }
    const prev = await q.query<{ provider: string; object_key: string }>(
      `update storage_objects set status = 'deleted' where store_id = $1 and kind = 'hero' and status = 'stored' and not (id = any($2::uuid[])) returning provider, object_key`,
      [store.id, `{${ids.join(',')}}`])
    const patch = JSON.stringify({ heroImageUrl: large, heroImageSmallUrl: small })
    await q.query(
      `insert into store_settings (store_id, profile) values ($1, $2::jsonb)
       on conflict (store_id) do update set profile = store_settings.profile || $2::jsonb`, [store.id, patch])
    return asFiles(prev)
  }).catch(async (e) => { await deleteFiles(files); throw e })
  await deleteFiles(old)
  return { url: large, smallUrl: small }
}

export async function removeHero(db: Db, storeId: string) {
  const old = await db.tx(async (q) => {
    const prev = await q.query<{ provider: string; object_key: string }>(`update storage_objects set status = 'deleted' where store_id = $1 and kind = 'hero' and status = 'stored' returning provider, object_key`, [storeId])
    await q.query(`update store_settings set profile = profile - 'heroImageUrl' - 'heroImageSmallUrl' where store_id = $1`, [storeId])
    return asFiles(prev)
  })
  await deleteFiles(old)
}

/** Cron: free space held by uploads that never arrived (raw bytes are never kept, so only rows change). */
export async function sweepReservations(db: Db) {
  const rows = await db.query<{ provider: string; object_key: string }>(
    `update storage_objects set status = 'deleted' where status = 'reserved' and reserved_until < now() returning provider, object_key`)
  await deleteFiles(asFiles(rows.filter((r) => r.provider === 'r2' || r.provider === 'supabase'))) // uploads that reached R2 but were never finished
  return rows.length
}
