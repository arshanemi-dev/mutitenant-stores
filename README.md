# mutitenant-stores

A multi-store wholesale platform (Next.js 16). One app serves three parts:

| Part | Where (local) | Who |
|---|---|---|
| Master admin panel | `http://app.localhost:3030/master` | Platform owner: admins, companies, stores, plans, payments, storage |
| Store admin panel | `http://app.localhost:3030/admin` | Store owner: products, orders, customers, dues, settings, seller managers |
| Storefront | `http://{slug}.localhost:3030` | Customers: catalog, cart, OTP login, checkout, bills, order history |

The full design is in [`plans/`](plans/README.md).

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
strong secrets. Set `DATABASE_URL` to a Postgres URL (Supabase works; use the pooler URL).

Cloudflare R2: set `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY` and `R2_BUCKET` (and optionally
`R2_PUBLIC_URL`, the bucket's public address, so photos load straight from Cloudflare). Then pick
"Platform Cloudflare R2" for a store in the master panel. Files saved before a switch stay where they are.

Not built yet (see `plans/15-roadmap.md`): custom domains through Vercel, the admin's own Supabase storage
(stores on "own storage" keep photos on the server's disk for now), product videos, uploads straight from
the browser to R2 (today photos pass through the app server, which Vercel limits to 4.5 MB per request),
real MSG91 WhatsApp document sending for bills (needs an approved template), and platform invoice PDFs.
