# mutitenant-stores

A multi-store wholesale platform (Next.js 16). One app serves three parts:

| Part | Where (local) | Who |
|---|---|---|
| Master admin panel | `http://app.localhost:3030/master` | Platform owner: admins, companies, stores, plans, payments, storage |
| Store admin panel | `http://app.localhost:3030/admin` | Store owner: products, inventory, open orders & bills, customers, dues, settings, seller managers |
| Storefront | `http://{slug}.localhost:3030` | Customers: catalog (Theme 1 or 2), cart → share → open order, confirm, bills, order history |

The full design is in [`plans/`](plans/README.md). How ordering, themes and inventory work: [`plans/16-quotes-themes-inventory.md`](plans/16-quotes-themes-inventory.md).

### How a buyer orders (quotation flow)

1. The buyer adds products to the cart, then taps **Share** (mobile number + WhatsApp code the first time; after that they stay logged in).
2. The cart becomes their **open order** (ORD-00012). More "Add to cart" goes into it. The seller is told on WhatsApp.
3. The seller opens it in the admin panel: changes quantity, rate, % off per product, adds/removes products, gives a
   discount on the whole order (% or ₹, spread over every product), writes a note, saves and shares it back.
4. The buyer can change quantities (not prices), share the link as a quotation, and **Confirm** (details are asked only once).
5. The seller saves the **invoice number** (the next number is filled in; it can be changed) and the bill PDF is made —
   details only, no bank account or payment QR. Share it on WhatsApp or download it.

### Store themes

Each store uses **Theme 1 · Classic** (catalog grid + product pages) or **Theme 2 · Quick order** (one page; every product
shows photos, colours, sizes with prices, a short description with "More details", and Add to cart → − qty +).
The store owner sets it in Settings → Theme & fonts; the master admin can set it (and all store settings) from the
store's page in the master panel.

## Run it

```bash
npm install
npm run dev          # http://app.localhost:3030  (no .env needed for local use)
```

The first start creates a local database in `.data/pglite` (PGlite: real Postgres in the app, no Docker)
and fills it with demo data:

| Login | Email | Password |
|---|---|---|
| Master admin | `master@demo.local` | `Master@12345` |
| Store admin | `admin@demo.local` | `Admin@12345` |
| Demo store | <http://demo.localhost:3030> | customers log in with any mobile number |

**One-time codes:** with no WhatsApp/SMS provider set up, every message (login codes, invites, bills sent
to WhatsApp) goes to the **dev inbox** at <http://app.localhost:3030/dev/outbox>. The master admin always
gets a code; a store admin gets one on a new browser.

Start again with fresh demo data: stop the dev server, then `npm run db:reset`.

## Check it

```bash
npm run typecheck
npm test             # unit tests + integration tests on an in-memory Postgres
npm run build
```

## How it is built

| Folder | What is in it |
|---|---|
| `proxy.ts` | Host routing only: app host → panels, any other host → `/s/{host}/…` (storefront). Sets the CSP nonce. |
| `app/master`, `app/admin/[store]` | Panel pages. Each starts with a server-side role/ownership check. |
| `app/s/[site]` | Storefront pages (reached only through the proxy rewrite). |
| `app/api/**` | JSON APIs. All go through `route()` in `lib/server/api.ts` (Origin check on writes, clean errors). |
| `lib/server/repos` | All database work. Every store query filters by `store_id`. |
| `lib/server/auth` | Sessions (hashed, revocable), OTP (HMAC, 5 tries, rate limits), panel login with OTP step. |
| `lib/server/storage` | Photo uploads: ticket → PUT → sharp → WebP 400/1000/2000 px, EXIF removed, quota checked. Stores set to **Cloudflare R2** in the master panel save to `{R2_BUCKET}/{adminUserId}/{storeId}/images/…` and `…/logo/…`; others use own storage (`STORAGE_DIR`). |
| `lib/server/bills` | Bill PDF (jsPDF + Noto Sans for ₹, UPI QR) rebuilt from the order snapshot; signed share links. |
| `lib/shared` | Code used by both browser and server: GST maths, GSTIN check, money, price tree, theme, schemas. |
| `db/platform`, `db/store` | SQL migrations, run in order at start (`_platform_migrations` records them). |

## Production settings

Copy `.env.example` to `.env.local` and fill it in. In production the app refuses to start without
strong secrets.

**Database:** the app has its own Supabase project. Run the SQL files in [`db/supabase/`](db/supabase/README.md)
(`01_schema.sql`, then `02_start_data.sql` with your master admin details), then set `DATABASE_URL` to the
Supabase *Transaction pooler* URI. The app uses only `DATABASE_URL`; Supabase's API keys are not needed, and the
schema locks that API out. After adding a migration, run `npm run db:sql` to rebuild `01_schema.sql`.

Cloudflare R2: set `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY` and `R2_BUCKET` (and optionally
`R2_PUBLIC_URL`, the bucket's public address, so photos load straight from Cloudflare). Then pick
"Platform Cloudflare R2" for a store in the master panel. Files saved before a switch stay where they are.

Not built yet (see `plans/15-roadmap.md`): custom domains through Vercel, the admin's own Supabase storage
(stores on "own storage" keep photos on the server's disk for now), product videos, uploads straight from
the browser to R2 (today photos pass through the app server, which Vercel limits to 4.5 MB per request),
real MSG91 WhatsApp document sending for bills (needs an approved template), and platform invoice PDFs.
