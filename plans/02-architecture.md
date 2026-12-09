# 02 — Architecture

## Context

**One Next.js app** serves everything: the master panel, the admin panel and every store website. The request's **host name** decides which part answers. This keeps one codebase, one deployment and one design system, and any number of stores can be added without new deployments.

> Next.js 16 has breaking changes. Before writing code, read the guides in `node_modules/next/dist/docs/` (see `AGENTS.md`). Important ones:
> - `01-app/03-api-reference/03-file-conventions/proxy.md`: `middleware` is now **`proxy.ts`**. It runs on the **Node.js runtime only**.
> - `01-app/02-guides/content-security-policy.md`
> - `01-app/02-guides/data-security.md`
> - `01-app/03-api-reference/04-functions/cacheTag.md`, `revalidateTag.md`, `updateTag.md`, `after.md`
> - `01-app/02-guides/upgrading/version-16.md`: `cookies()`, `headers()`, `params` and `searchParams` are all **async**. `revalidateTag(tag, 'max')` needs a second argument.

---

## Tech stack

| Layer | Choice | Why |
|---|---|---|
| Framework | **Next.js 16** (App Router, Turbopack), **React 19**, **TypeScript** (strict) | Same family as the reference app. Types protect store IDs and money values. |
| Styling | **Tailwind CSS v4** + CSS variables (`@theme`) | Same as the reference. Per-store themes become CSS variables. |
| Database | **Supabase Postgres**, used **only from the server** | Same as the reference. Also lets an admin bring their own Supabase project. |
| DB access | `@supabase/supabase-js` (data), `postgres` driver (migrations only) | The JS client is enough for CRUD. Migrations need raw SQL. |
| Validation | **zod** schemas in `lib/shared/schemas` (used by forms and APIs) | One rule set for both sides. |
| Cache + limits | **Postgres table `rate_limits`** (Redis optional later) | Rate limits and OTP limits shared by all server copies, and they fail closed. The reference's in-memory limits only count per server copy. |
| Hosting | **Vercel** | Wildcard sub-domains + custom domains through an API, plus cron jobs. |
| Domains | `@vercel/sdk` (`projectsAddProjectDomain`, `projectsVerifyProjectDomain`, `domainsGetDomainConfig`) | Adds a customer's domain and gets its SSL certificate. |
| Files | **Supabase Storage** (signed upload URLs) and **Cloudflare R2** (S3 presigned PUT via `@aws-sdk/client-s3`) | See [12-storage-and-quotas.md](12-storage-and-quotas.md). |
| Images | **sharp** | Re-encodes uploads to WebP in 3 sizes and removes EXIF/GPS data. |
| Drag and drop | **dnd-kit** (sortable) | Works with mouse, touch and keyboard. |
| PDF | **jsPDF + jspdf-autotable** (server side) with an embedded **Noto Sans** font | Reuses the reference bill layout. The embedded font prints the real ₹ sign (the reference prints "Rs."). |
| Messages | **MSG91** (WhatsApp + SMS), **nodemailer** (email) | Same providers as the reference. |
| Bot check | **Cloudflare Turnstile** on "send OTP" | Stops OTP spam (SMS pumping). |
| Charts / Excel | chart.js, exceljs | Same as the reference. |
| Analytics / errors | PostHog (reuse), structured server logs | Same as the reference. |
| Tests | **Vitest**, **Playwright**, axe-core, local Supabase (Docker) | See [14-testing-plan.md](14-testing-plan.md). |

---

## Hosts — 3 "surfaces"

| Host | Surface | Who |
|---|---|---|
| `app.yourplatform.com` | Login, `/master/*`, `/admin/*` | master_admin, admin |
| `{slug}.yourplatform.com` | Storefront of that store | customers |
| `shop.customer-domain.com` (custom) | Storefront of the linked store | customers |
| `cdn.yourplatform.com` | Public product images from R2 | everyone |

**Local development** uses the same idea without DNS work. Chrome and Firefox send `*.localhost` to your own computer:

- `app.localhost:3000` → panels
- `demo.localhost:3000` → the store with slug `demo`

### Why panels live only on `app.` and never on store domains

- Panel cookies are **host-only** on `app.yourplatform.com`, so a store domain can never read or send them.
- Store pages can't be used to attack the panels, even if one store's content were broken.
- One login page and one security setup for all sellers.

---

## Request flow (`proxy.ts`)

> **Changed while building (2026-12-08).** The proxy no longer looks anything up. The Next 16 docs say the
> proxy should not depend on shared modules, globals or the database, so it only decides **which part of the
> app** serves a host. The store layout finds the store (one indexed query per request, cached for that request).
> Rate limits and OTP limits live in the database (`rate_limits` table), so no Redis is needed to start.
> Redis can come back later as a cache in front of the host lookup if traffic needs it.

```
request ──► proxy.ts  (no database, no shared code)
              │ 1. host = lowercase Host header
              │ 2. host == APP_HOST (app.yourplatform.com)  → panels; a direct /s/* visit → 404
              │ 3. host == the bare platform domain          → redirect to APP_HOST
              │ 4. any other host = a store:
              │      /_next/*, /media/*, /api/store/*        → pass through
              │      other /api/*, /admin*, /master*, /s/*   → 404
              │      everything else                          → rewrite to /s/{host}{path}
              │ 5. fresh CSP nonce on every request (script-src 'nonce-…' 'strict-dynamic')
              ▼
         app/s/[site]/layout.tsx  → getStorefront(host): sub-domain slug or an active custom domain
                                   → not found / suspended → 404
```

Rules:

- **The proxy is never the security check.** Every page and route handler checks the session, the role and
  store ownership itself (`lib/server/auth/guards.ts`, `lib/server/adminRoute.ts`). Another store's slug gives 404.
- `/api/store/*` routes find the store from the Host header the same way, so a customer cookie from one store
  never works on another (`sessions.store_id` must match).
- Reserved sub-domains can never be store slugs: `www, app, api, admin, master, cdn, mail, static, assets, help, support, status, blog, docs, dev, test, store, shop, login, billing, media` (`lib/shared/text.ts`).
- Local development: `app.localhost:3030` (panels) and `{slug}.localhost:3030` (stores). Browsers send
  `*.localhost` to your own computer, so no hosts-file change is needed.

---

## Where data lives

```
                ┌───────────────────── Platform DB (Supabase) ─────────────────────┐
                │ platform_users, admin_profiles, stores, store_domains,            │
                │ store_connections (encrypted), platform_plans,                    │
                │ store_subscriptions, platform_invoices/payments, sessions,        │
                │ otp_challenges, audit_log, storage_objects, notification_outbox, │
                │ store_daily_stats, platform_settings                              │
                │                                                                   │
                │ + store data for stores with data_location = 'shared'             │
                └───────────────────────────────────────────────────────────────────┘
                ┌──────────── Admin's own Supabase (data_location = 'own') ─────────┐
                │ same store-data tables, same migrations, same code                │
                └───────────────────────────────────────────────────────────────────┘
```

- **Store data** (products, customers, orders, ledger, settings) uses **one schema**. Every table has `store_id`, even in an admin's own database, so the code is identical.
- `getStoreDb(storeId)` returns the right client:
  - The platform client for `shared` stores.
  - A client built from decrypted `store_connections` for `own` stores, cached in memory per server copy and keyed by `storeId + key_version`.
- **Login, sessions, OTP, plans, quotas and the message outbox always stay in the platform DB.** So login and limits never depend on an admin's own database being up.
- The **master dashboard** never queries every store database live. A nightly job (and a write after each order) fills `store_daily_stats`.

Full tables: [03-database.md](03-database.md).

---

## Caching

| What | How | Cleared when |
|---|---|---|
| Domain → store | React `cache()` per request (one indexed query) | Always fresh: a paused or new domain works on the next request |
| Store settings (theme, logo, company) | `'use cache'` + `cacheTag('store:{id}:settings')` | Admin saves settings → `revalidateTag(tag, 'max')` |
| Product list / product page | `cacheTag('store:{id}:products')`, `cacheTag('product:{id}')` | Product saved, stock changed, plan limit changed |
| Cart, login state, order history | **Not cached** (per customer, read on the server for each request) | — |

- The `cacheComponents: true` setting stays **off** in Phase 0. It is turned on only after the storefront CSP choice is made, because nonce-based CSP forces dynamic pages (see [04-security.md](04-security.md#content-security-policy)).
- Panels are always dynamic (per user).

---

## Background work

| Job | How | Schedule |
|---|---|---|
| Make bill PDF + send WhatsApp after an order | `after()` right after the response, **plus** the `notification_outbox` table for retries | Instant, with retry every minute |
| Outbox retry (WhatsApp / SMS / email) | Vercel Cron → `/api/cron/outbox` | Every 1 min |
| Domain checks (DNS / SSL status) | Vercel Cron → `/api/cron/domains` | Every 10 min for pending domains |
| Plan expiry, grace, pause, reminders | Vercel Cron → `/api/cron/subscriptions` | Every hour |
| Storage check (compare `storage_objects` with the bucket) | Vercel Cron → `/api/cron/storage` | Nightly |
| `store_daily_stats` rollup | Vercel Cron → `/api/cron/stats` | Nightly |
| Clean old OTPs, expired sessions, unused upload tickets | Vercel Cron → `/api/cron/cleanup` | Hourly |

- Every cron route requires `Authorization: Bearer ${CRON_SECRET}`.
- Every job is **safe to run twice**: it uses locks, or it only moves rows from one status to the next.

---

## Folder structure

```
mutitenant-stores/
├─ app/
│  ├─ (platform)/                      # app.yourplatform.com
│  │  ├─ login/  invite/[token]/  forgot-password/
│  │  ├─ master/                       # master_admin only (layout checks role)
│  │  │  ├─ page.tsx                   # dashboard
│  │  │  ├─ admins/  stores/  domains/  plans/  subscriptions/
│  │  │  ├─ payments/  storage/  audit/  settings/
│  │  └─ admin/
│  │     ├─ page.tsx                   # store picker (if more than one store)
│  │     └─ [store]/                   # admin only, must own this store
│  │        ├─ page.tsx                # dashboard
│  │        ├─ orders/  products/  inventory/  customers/  accounts/  sales/
│  │        ├─ plan/                   # "My plan"
│  │        └─ settings/ (store, company, theme, bill, seller-managers, storage)
│  ├─ s/[site]/                        # storefront (reached only by rewrite)
│  │  ├─ page.tsx                      # home
│  │  ├─ p/[slug]/  c/[slug]/  company/  cart/  checkout/
│  │  ├─ orders/  orders/[id]/  account/  login/  bill/[token]/  paused/
│  │  ├─ sitemap.ts  robots.ts
│  └─ api/
│     ├─ auth/  master/  admin/[store]/  store/  uploads/
│     ├─ webhooks/msg91/  cron/*
├─ proxy.ts
├─ lib/
│  ├─ server/                          # every file starts with import 'server-only'
│  │  ├─ auth/        sessions.ts otp.ts guards.ts passwords.ts stepUp.ts
│  │  ├─ tenancy/     resolveHost.ts storeContext.ts getStoreDb.ts
│  │  ├─ db/          platformDb.ts migrate.ts
│  │  ├─ repos/       products.ts orders.ts customers.ts ledger.ts settings.ts …
│  │  ├─ plans/       limits.ts subscriptions.ts platformBilling.ts
│  │  ├─ storage/     providers/supabase.ts providers/r2.ts quota.ts images.ts
│  │  ├─ bills/       pdf.ts numbering.ts statement.ts
│  │  ├─ notify/      whatsapp.ts sms.ts email.ts outbox.ts
│  │  ├─ domains/     vercel.ts
│  │  └─ security/    crypto.ts rateLimit.ts csrf.ts audit.ts turnstile.ts
│  └─ shared/                          # pure functions, safe on both sides
│     ├─ money.ts gst.ts gstin.ts stateCodes.ts amountInWords.ts
│     ├─ priceTree.ts periods.ts slugPolicy.ts
│     └─ schemas/  (zod)
├─ components/
│  ├─ ui/        Button Input Select Modal Drawer Tabs Badge Toast DataTable
│  │             EmptyState Skeleton UsageBar ConfirmDialog OtpInput …
│  ├─ panel/     Shell Sidebar Topbar CommandPalette PageHeader StickySaveBar
│  ├─ master/  admin/  store/
├─ db/
│  ├─ platform/migrations/0001_init.sql …
│  └─ store/migrations/0001_init.sql …
├─ scripts/  migrate-platform.ts  migrate-stores.ts  seed-dev.ts  security-check.ts
├─ tests/    unit/  integration/  e2e/  fixtures/
└─ plans/    (these documents)
```

Rules for the code:

- **`lib/server/*` can never be imported by a client component.** `import 'server-only'` turns a mistake into a build error.
- **Repositories always take `storeId` as their first argument** and add `.eq('store_id', storeId)` themselves. Routes never write raw queries.
- `storeId` always comes from the **session or host**, never from the request body.
- Money is always an **integer in paise** (`bigint` in SQL). No floats.

---

## Environment variables (names only)

| Group | Variables |
|---|---|
| App | `NEXT_PUBLIC_PLATFORM_DOMAIN`, `NEXT_PUBLIC_APP_HOST`, `NODE_ENV` |
| Platform DB | `SUPABASE_URL`, `SUPABASE_SECRET_KEY`, `PLATFORM_DB_URL` (migrations only) |
| Secrets | `SESSION_SECRET`, `OTP_HMAC_SECRET`, `DATA_ENCRYPTION_KEYS` (versioned list), `CRON_SECRET`, `BILL_TOKEN_SECRET` |
| Redis (optional, later) | `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN` — not used yet; limits are in Postgres |
| Vercel domains | `VERCEL_TOKEN`, `VERCEL_TEAM_ID`, `VERCEL_PROJECT_ID` |
| R2 | `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET`, `R2_PUBLIC_BASE_URL` |
| MSG91 | `MSG91_AUTH_KEY`, `MSG91_WHATSAPP_NUMBER`, `MSG91_WA_OTP_TEMPLATE`, `MSG91_WA_BILL_TEMPLATE`, `MSG91_SMS_TEMPLATE_ID`, … |
| Email | `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS` |
| Bot check | `TURNSTILE_SITE_KEY`, `TURNSTILE_SECRET_KEY` |

- All values are **checked at boot** with a zod schema (the same idea as the reference `lib/env.js`).
- The app refuses to start if a secret is missing or too short.
- **Only `NEXT_PUBLIC_*` values reach the browser, and none of them are secrets.**
