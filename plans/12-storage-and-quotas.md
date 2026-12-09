# 12 — Storage and Quotas

## Context

Product photos are the biggest data in the platform. The master admin decides **per admin / store** where files go:

| Mode | Where files go | Limit | Who pays |
|---|---|---|---|
| **`supabase`** (default, free) | The Supabase project that holds the store's data: the **platform** project for shared stores, the **admin's own** project for own-DB stores | **Hard 1 GB**. Uploads are **blocked** when full. | Free (inside the plan) |
| **`r2`** (paid add-on) | The platform's **Cloudflare R2** bucket, under `stores/{storeId}/…`, served from `cdn.yourplatform.com` | Quota set by the master (for example 10 / 25 / 50 GB) | Extra charge on the platform bill |

The admin always sees how much is used. When the limit is reached, **no more photos can be added**, and the message says why and what to do.

---

## 1. Counting usage (exact, our own numbers)

- **Every stored file** is one row in `storage_objects` (platform DB) with its **real size in bytes**.
- **Used** = `SUM(bytes)` of the store's rows with status `stored` + `reserved`.
- Uploads in progress **hold space** (`reserved`, valid 15 minutes) so 10 parallel uploads can't jump over the limit together.
- **Nightly check** (`/api/cron/storage`):
  - Lists the real bucket objects for each store and compares them with our rows.
  - Deletes files that have no row (left-overs older than 24 h).
  - Marks rows whose file is missing, and reports anything that doesn't match to the master.
- **What counts:** product photos (all sizes), logo, favicon, signature/stamp image.
- **What doesn't count:** bills and statements. They aren't stored (they're rebuilt from the order, [10](10-bills-and-whatsapp.md#pdf-layout-a4)).

## 2. Warnings and the block

| Used | What the admin sees |
|---|---|
| < 80 % | Usage bar in Settings → Storage and on the photo upload area |
| ≥ 80 % | Yellow note: "You have used 82 % of your 1 GB storage" + email/WhatsApp once |
| ≥ 95 % | Orange note on every product edit page |
| **100 %** | **Upload buttons disabled.** "Storage full (1 GB). Delete unused photos or ask the platform for more space." The server also refuses the ticket with `QUOTA_FULL`, so the block can't be skipped. |

The master sees the same bars for every store and can switch the mode or raise an R2 quota.

---

## Upload pipeline

Vercel functions accept **at most 4.5 MB** per request, and photos can be **30 MB**. So the file **never passes through our server**: the browser uploads it straight to storage with a one-time signed URL.

```
 Browser                          Our server                         Storage (Supabase / R2)
   │ 1. pick files (≤ 30 MB each,      │                                   │
   │    ≤ 5 per color, image types)    │                                   │
   │──2. POST /images/ticket ─────────►│ check: admin owns store,          │
   │     {nodeId, size, type}          │  photos for this color < 5,       │
   │                                   │  size ≤ 30 MB, type allowed,      │
   │                                   │  reserve_storage(size) ✓          │
   │◄── signed upload URL (2 min, ─────│  raw path: raw/{store}/{random}   │
   │     one exact path)               │                                   │
   │──3. PUT file ──────────────────────────────────────────────────────►  │
   │──4. POST /images/confirm ────────►│ read the file from storage:       │
   │     {ticketId}                    │  real size ≤ 30 MB? magic bytes = │
   │                                   │  JPEG/PNG/WebP/HEIC/AVIF?          │
   │                                   │ sharp: auto-rotate, strip EXIF/GPS,│
   │                                   │  make WebP 400 / 1000 / 2000 px ──►│ store/{store}/p/{product}/…
   │                                   │ delete raw file ─────────────────►│
   │                                   │ confirm_storage(real bytes of the │
   │                                   │  3 WebP files); add product_images │
   │◄── photo {id, urls, position} ────│                                   │
```

### Details

- **Signed URLs:**
  - Supabase: `createSignedUploadUrl(path)` → the browser calls `uploadToSignedUrl(path, token, file)`.
  - R2: an S3 **presigned PUT** URL with `Content-Length` and `Content-Type` fixed in the signature.
- **Bucket rules** (an extra safety layer): the Supabase bucket is made with `fileSizeLimit: '30MB'` and `allowedMimeTypes: ['image/jpeg','image/png','image/webp','image/heic','image/heif','image/avif']`.
- **Processing:**
  - The server output is at most 2000 px on the long side, WebP quality about 80.
  - A typical 30 MB phone photo ends up at **about 0.3–0.6 MB for all 3 sizes**, so 1 GB holds roughly **2,000 photos**.
- **"Keep originals"** (master setting, off by default): the original is kept in a private folder and **counts toward the quota**.
- **Optional in the browser:** photos over 8 MB are shrunk in the browser to about 4000 px before upload. This makes uploads on mobile data much faster. The server still checks everything.
- **Failure cleanup:**
  - If confirm fails or the user leaves, the reservation ends after 15 minutes, and the cleanup cron deletes the raw file.
  - The browser shows "Upload failed — Retry".
- **Deleting a photo:**
  - Removes the 3 WebP files from storage.
  - Marks the `storage_objects` rows `deleted`.
  - Moves the other photos up (positions 0..n-1).
  - The usage drops at once.
- **Public URLs:**
  - Supabase public bucket path, or `cdn.yourplatform.com/stores/{storeId}/…` for R2.
  - File names are random, and long cache headers are set because files never change (a new upload = a new name).

---

## 3. Provider code

`lib/server/storage/`:

```ts
interface StorageProvider {
  createUploadUrl(path: string, contentType: string, bytes: number): Promise<{ url: string; token?: string }>
  read(path: string, range?: [number, number]): Promise<Buffer>
  put(path: string, body: Buffer, contentType: string): Promise<void>
  remove(paths: string[]): Promise<void>
  list(prefix: string): AsyncIterable<{ path: string; bytes: number }>
  publicUrl(path: string): string
}
// providers/supabase.ts  (platform project or the store's own project via getStoreDb)
// providers/r2.ts        (S3 API)
// getStorage(storeId) → picks by stores.storage_mode
```

`quota.ts` wraps `reserve_storage` and `confirm_storage` ([03-database.md](03-database.md#database-functions-run-in-one-transaction)).

---

## 4. Switching mode (Phase 5)

When the master switches a store from `supabase` to `r2` (or back):

1. A background job copies every `stored` object to the new place (in batches, can be resumed).
2. It checks the count and the bytes.
3. It updates the URLs in `product_images.variants`.
4. It switches `stores.storage_mode`.
5. It deletes the old files after 7 days.

During the copy, new uploads are paused for that store, with the message "Storage is being moved, try again in a few minutes".

---

## 5. Logo, favicon, signature

- These use the same ticket → confirm flow.
- Logo: PNG/WebP/JPEG, re-encoded to WebP (max 512 px wide). SVG is **not allowed** (security).
- Favicon: made from the logo in sizes 32/180/512.
- Signature/stamp: PNG with a see-through background kept, max 600 px.

---

## 6. Tests

- **Unit:** quota maths (reserved + stored vs limit), the warning thresholds.
- **Integration:**
  - 10 parallel tickets near the limit → only those that fit get through.
  - A reservation ends after 15 minutes.
  - Confirm with a **fake image** (a `.jpg` that is really a PDF or HTML) → refused, raw file deleted.
  - A 31 MB file → refused at the ticket **and** at confirm.
  - The 6th photo for one color → refused.
  - Deleting frees the bytes.
- **E2E:**
  - Upload 3 photos → reorder by drag and drop → reload → the order is kept.
  - Fill a test store to its quota (a tiny test quota) → the upload button is disabled and the message is shown.
