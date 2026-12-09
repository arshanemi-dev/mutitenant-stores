# 08 — Product Catalog

## Context

Sellers list products like "Cotton Kurti" that come in many **colors**, and each color in many **sizes**. Prices can differ by color or by size. Buyers need to see **photos of each color**.

So a product is a **tree**: Product → Color → Size. The price can be set at **any level** and lower levels take it from above unless they set their own.

---

## 1. Product fields

| Field | Rules |
|---|---|
| **Product SKU** * | Unique in the store. A–Z, 0–9, `-`, at most 32 characters, stored in capitals. |
| **Title** * | 3–120 characters |
| **Description** | Rich text (bold, italic, lists, small headings, links), cleaned on the server, at most 10 000 characters |
| Category | Optional, from the store's category tree |
| **Base price** * | ₹, whole paise inside. It is the price used when no lower level sets one. |
| MRP | Optional (shown crossed-out) |
| **GST %** * | 0 / 5 / 12 / 18 / 28 (list kept in settings) |
| **HSN code** | 4–8 digits (needed on tax bills) |
| Unit | pcs / set / box / kg / m … |
| Minimum order qty | Default 1 (wholesale may need 10) |
| Status | Draft / Active / Archived |
| URL slug | Made from the title, editable, unique in the store |

**Plan limit:** creating, duplicating or restoring a product checks the plan's product limit. See [06-subscription-plans-and-limits.md](06-subscription-plans-and-limits.md#2-counting-products).

---

## 2. Variation tree (multi-level)

- **Default levels:** Level 1 = **Color**, Level 2 = **Size**.
- The admin can **rename** levels (for example "Shade", "Pack size"), **remove** Size (color only), or **add a 3rd level** (for example Color → Size → Pack). The maximum is **3 levels**.
- A product with **no levels** is a simple product: it is itself the one sellable item.
- **Different colors may have different sizes:** Red has S, M, L; Blue has M, L, XL. This is why we use a tree and not a fixed grid.

```
Cotton Kurti  (SKU KRT-101, base ₹450)
├─ Red      (price —  → ₹450)      📷 ×4
│  ├─ S     (price —  → ₹450)  stock 12   SKU KRT-101-RED-S
│  ├─ M     (price —  → ₹450)  stock 20   SKU KRT-101-RED-M
│  └─ XL    (₹490)             stock  5   SKU KRT-101-RED-XL
└─ Blue     (₹470)                 📷 ×2
   ├─ M     (price —  → ₹470)  stock  8   SKU KRT-101-BLU-M
   └─ L     (price —  → ₹470)  stock  0   SKU KRT-101-BLU-L
```

### Limits (to keep pages fast)

- At most 3 levels.
- At most 30 values per level under one parent.
- At most **300 sellable items** (leaves) per product.

### Color level

- Every color value has a **name** and a **swatch** (`#RRGGBB`, picked or typed).
- A quick list of common colors with names is offered.

### Sellable items (leaves)

- Only the **last level** holds **stock** and a **SKU**.
- The SKU is made automatically: `{Product SKU}-{first 3 letters of each value, capitals}`, for example `KRT-101-RED-XL`. It can be edited and must be unique in the store.
- Each leaf can be turned **on/off** (hidden from buyers without deleting).

### Quick build

1. "Add colors": pick several at once.
2. "Add sizes to all colors": pick S, M, L, XL → all combinations are made.
3. Remove the ones you don't sell.

---

## 3. Price at every level

**Rule:** the price used for a sellable item is **the nearest price set**, going up the tree:

```
effectivePrice(node) = node.price ?? effectivePrice(node.parent) ?? product.base_price
```

- `price = NULL` means "take it from above". The editor shows a grey **"₹450 · from Red"** hint.
- The admin can set a price at **any** node: product, color, size, pack.
- **Helpers:**
  - "Set this price for all sizes of Red".
  - "Clear prices below this level" (so they inherit again).
  - "+₹X for XL and above" (bulk change).
- The **storefront shows a price range** on cards (`₹450 – ₹490`) and the exact price once a size is picked.
- The code lives in `lib/shared/priceTree.ts` (a pure function), with unit tests:
  - Inherit through 3 levels.
  - Override in the middle.
  - Base price only.
  - Zero price allowed but warned.

---

## 4. Photos (only on level-1 values, usually Color)

| Rule | Value |
|---|---|
| Where | **Each level-1 value** (each color). Simple products keep photos on the product itself. |
| How many | **At most 5 photos** per color |
| File size | **At most 30 MB** per photo (checked in the browser **and** on the server) |
| Types | JPEG, PNG, WebP, HEIC/HEIF (iPhone), AVIF. **No SVG, no GIF.** |
| Order | **Drag and drop** to reorder. Also **⋯ menu → Move to first / Move to last / Delete**. |
| Cover | **The first photo is the cover** for that color. The first color's cover is the product card image. |
| Delete | Asks to confirm. It removes the file from storage and frees quota. |
| Alt text | Filled by default as "{Title} – {Color} – photo N", editable |

### Gallery component (`components/admin/ColorGallery.tsx`)

```
Red  ●  (4 of 5 photos)                                         [ + Add photos ]
┌──────┐ ┌──────┐ ┌──────┐ ┌──────┐ ┌ ─ ─ ─ ┐
│COVER │ │  2   │ │  3   │ │  4   │   drop
│ ⠿ ⋯  │ │ ⠿ ⋯  │ │ ⠿ ⋯  │ │ ⠿ ⋯  │   here
└──────┘ └──────┘ └──────┘ └──────┘ └ ─ ─ ─ ┘
⠿ = drag handle    ⋯ = Move to first · Move to last · Delete
```

- Built with **dnd-kit sortable**, which supports mouse, **touch** (long-press on phones) and **keyboard** (Space to pick up, arrows to move, Space to drop). Screen readers hear "Photo 3 of 4 moved to position 1".
- **New order:**
  - Shown at once (optimistic).
  - Then saved with one call: `PATCH …/images/order` `{ nodeId, imageIds[] }`.
  - The server checks that the IDs belong to that color and saves `position 0..n-1` in one transaction.
  - If saving fails, the old order comes back and an error toast shows.
- **"Add photos"** accepts several files at once. If more are picked than free slots, only the first free ones are taken and a note says "Only 5 photos per color: 2 were not added".
- **Each upload shows a progress bar** with Cancel. Uploads run 2 at a time.
- **Too-big files** (> 30 MB) are refused **before** upload, with the file name and size.
- **Storage full** → the "Add photos" button is disabled with a message ([12-storage-and-quotas.md](12-storage-and-quotas.md)).
- **Drag a photo to another color** is **not** allowed in version 1 (it would confuse covers). Delete and upload again instead.

### Upload pipeline (short version, full one in [12](12-storage-and-quotas.md#upload-pipeline))

`ask for ticket → upload straight to storage → confirm → server checks bytes + makes WebP sizes (400, 1000, 2000 px) → photo saved`

---

## 5. Stock

- Stock lives only on **sellable items** (leaves).
- **Every change writes an `inventory_movements` row:** order (−), cancel (+), return (+), manual adjust (±, reason required), import, opening stock.
- **Store setting "Allow orders when out of stock"** (default **off**):
  - **Off:** buyers see "Out of stock", and `place_order` refuses items without enough stock.
  - **On:** stock can go below zero (for made-to-order sellers).
- **Low-stock threshold** per product (default 5). The dashboard lists low items.

---

## 6. Product editor screen

```
← Products   Cotton Kurti                         Draft ▾    [ Preview ] [ Save ]
──────────────────────────────────────────────────────────────────────────────
[ Basics ] [ Variations & prices ] [ Photos ] [ Stock ] [ SEO ]       (tabs on phone,
                                                                        one long page on desktop
Basics:   SKU · Title · Description · Category · GST % · HSN · Unit · Min qty · Base price

Variations & prices:
  Levels:  [Color ▾] → [Size ▾]  (+ add level)
  ┌ Red ●  price [  —  ] ₹450 from product   [ + sizes ]  ⋯
  │   S   price [  —  ] ₹450 from Red   stock [12]  SKU KRT-101-RED-S   on ●
  │   M   price [  —  ] ₹450 from Red   stock [20]  SKU KRT-101-RED-M   on ●
  │   XL  price [ 490 ]                 stock [ 5]  SKU KRT-101-RED-XL  on ●
  └ Blue ● price [ 470 ] …
  Colors and sizes can be reordered by drag and drop too.

Photos:  one ColorGallery per color (see above)
```

- **Sticky save bar:** "Unsaved changes · [Discard] [Save]".
- **Save** sends the whole product tree. The server:
  - checks it with zod;
  - compares it with the DB;
  - writes it in **one transaction**;
  - returns the saved tree.
- **Two admins editing at once:** the product has `updated_at`. If it changed since the page was opened, the save is refused with "Someone else changed this product. Reload to see their changes." No silent overwrite.
- **Preview** opens the storefront product page in a new tab (drafts are visible only to the admin).
- **"Duplicate product"** copies the tree and prices but not the photos or stock. It counts toward the plan limit.

---

## 7. Excel import / export

- **Export:** one row per sellable item: Product SKU, Title, Category, GST, HSN, Base price, Level 1, Level 2, Level 3, Item price, Item SKU, Stock, Status.
- **Import:**
  - Steps: upload → **preview with errors per row** → confirm.
  - Products are matched by Product SKU, then items by Item SKU.
  - New products count toward the plan limit. The preview tells how many fit.
  - Photos are **not** imported from Excel in version 1.

---

## 8. Storefront behaviour (summary)

Full page design is in [09-storefront.md](09-storefront.md).

- **Product card:** cover photo of the first color, title, price range, color dots.
- **Product page:**
  - Picking a color **switches the gallery** to that color's photos.
  - The size chips show only the sizes of that color; out-of-stock sizes are greyed out.
  - The price updates to the exact item price.

---

## 9. APIs (admin)

| Method + path | What |
|---|---|
| `GET /api/admin/{store}/products?q=&status=&category=&page=` | Server-side list |
| `POST /api/admin/{store}/products` | Create (plan limit check) |
| `GET / PUT /api/admin/{store}/products/{id}` | Read / save the whole tree (with `updated_at` check) |
| `POST …/products/{id}/duplicate` · `…/archive` · `…/restore` | Duplicate · Archive · Restore (limit check) |
| `POST …/products/{id}/images/ticket` | Ask for an upload ticket (count, size, quota checks) |
| `POST …/products/{id}/images/confirm` | Confirm an upload → process → save |
| `PATCH …/products/{id}/images/order` | Save the photo order |
| `DELETE …/products/{id}/images/{imageId}` | Delete a photo |
| `POST …/inventory/adjust` · `GET …/inventory/movements` | Stock |
| `POST …/products/import` (preview) · `POST …/products/import/commit` | Excel |

Every route:

- starts with `requireStoreAdmin(store)`;
- checks its input with zod;
- uses the `repos/products.ts` functions (always scoped by `storeId`).
