# 15 — Roadmap (build phases)

## Context

We build in **7 phases**. Each phase ends with something that **works end to end and is tested**, so we never have half-built parts lying around.

- **Plans and product limits come early** (Phase 1–2), because a store can't go live without a plan, and the limit controls product creation.
- **Harder setups** (custom domains, R2, admin's own Supabase) come **after** the main selling flow works on the shared database.

---

## Phase 0: Foundations

**Tasks:**

- Create the Next.js 16 app in this repo:
  - TypeScript strict, Tailwind v4, ESLint (with the "no DB client in routes" rule), Prettier.
  - Read `node_modules/next/dist/docs` for proxy, caching and CSP first.
- `lib/env.ts` checks all environment variables at boot (zod).
- **Testing setup:** Vitest, Playwright, local Supabase (Docker) + MinIO, and the test inbox for messages.
- **CI on GitHub Actions** (lint, types, unit, integration, E2E) and protected `main`.
- **Design system:**
  - Port the reference `components/admin/*` pieces to TypeScript.
  - Add DataTable (server-side), Drawer, Tabs, Badge, EmptyState and UsageBar.
  - Panel shell with Sidebar, Topbar and command palette.
- **Platform DB migrations** `0001`, plus the migration runner with `_platform_migrations`.
- **`proxy.ts` host routing** (app vs `{slug}.localhost`) with Redis, the `/s/*` direct-visit block, and security headers.
- **Storefront CSP decision:** try experimental SRI. If it isn't usable, use the non-nonce strict CSP ([04](04-security.md#content-security-policy)).

**Exit checks:**

- `app.localhost:3000` and `demo.localhost:3000` show different placeholder pages.
- CI is green.
- The header check passes.

---

## Phase 1: Platform core (master admin, login, plans)

**Tasks:**

- **Auth:**
  - DB sessions with `__Host-` cookies.
  - Passwords (bcrypt 12).
  - OTP (hashed, atomic attempts, Redis limits, Turnstile, WhatsApp → SMS → email via MSG91, reusing the reference delivery order).
  - Step-up OTP.
  - Lock after 5 tries.
  - Audit log.
- **Master panel:**
  - Dashboard (basic).
  - **Admins** (company, GST, address 1, address 2, mobile, email; invite flow).
  - **Stores** (create stepper).
  - **Sub-domains**.
  - Platform settings.
- **Plans:**
  - Plans page with the default **Monthly 30 / Quarterly 50 / Yearly 100** (prices set by the master).
  - Assign a plan in the store stepper.
  - Subscriptions list.
  - `run_subscription_clock` cron (grace, pause, reminders).
  - Renew / change / extend / extra slots / pause.
- **Admin:** invite accept → mobile + email OTP → password → empty admin panel with "My plan" and the setup checklist.
- Store data migration `0001` (settings, seller managers) on the shared DB.

**Exit checks:**

- E1 passes.
- The role matrix covers all routes.
- The subscription clock tests pass with fake time.
- The security check passes.

---

## Phase 2: Catalog, photos, storage, product limits

**Tasks:**

- **Product data:**
  - Categories.
  - Products (SKU, title, description, GST, HSN, unit, min qty, base price).
  - The **variation tree** (Color → Size, up to 3 levels).
  - **Price at every level** (`priceTree.ts`) and auto SKUs.
- **Product editor:** VariantTreeEditor and the sticky save bar, plus the "changed by someone else" check.
- **Photos:**
  - Ticket → direct upload → confirm → sharp WebP.
  - **5 per color, 30 MB.**
  - **ColorGallery drag-drop + Move to first/last + Delete.**
- **Storage:** `storage_objects`, `reserve_storage`/`confirm_storage`, the **1 GB block**, the usage bar and the nightly check.
- **Product limit:**
  - `create_product` / `restore_products` / `apply_plan_limit` with a per-store lock.
  - The counter "X of Y" and the disabled buttons.
  - Excel import partial fit.
  - Storefront cap.
- **Inventory:** movements, adjust, low stock, Excel export/import.

**Exit checks:**

- E3, E4 and E8 pass.
- The race tests (29/30 create, parallel tickets) pass.
- The fake-image upload is refused.

---

## Phase 3: Storefront and ordering

**Tasks:**

- **Store theme:** applied from settings (CSS variables, fonts via next/font, font scale).
- **Pages:** Home, category, search, product page (gallery per color, size chips, live price, sticky bar), **Company details** page.
- **Cart:** browser → server merge, fresh prices.
- **OTP login** for customers (auto-create, one account per store).
- **Checkout** (4 steps) → `place_order` (stock lock, version check, idempotency, gapless bill number, ledger debit).
- **Bill PDF:**
  - Server jsPDF + Noto Sans ₹, GST split and UPI QR.
  - Built from the snapshot.
  - `/bill/{token}`.
- **WhatsApp:**
  - Seller managers' verification.
  - `sendWhatsappDocument` (**check the MSG91 document-template payload against their docs first**).
  - Get the **Meta template approval**.
  - Outbox + retries + delivery webhook.
  - "Share on WhatsApp" buttons.
- **Order history**, order detail, download the bill again, "Order again", account page.
- SEO basics (metadata, sitemap, robots, JSON-LD).

**Exit checks:**

- E2, E5 and E6 pass.
- The 50-parallel-orders number test passes.
- The PDF text check passes.
- Lighthouse is within budget.

---

## Phase 4: Admin operations

**Tasks:**

- **Orders:** list (server paging, saved views), drawer and detail, status moves, cancel/return with credit note, bulk actions, resend WhatsApp.
- **Customers:** create by admin, profile, addresses, block, privacy export/delete.
- **Accounts:** ledger, record payment (oldest first / choose bills), mark paid, void, dues overview, ageing, statement PDF + WhatsApp, Excel.
- **Sales reports** + GST summary + Excel.
- **Dashboard** cards and chart.
- **Settings:** theme presets, **font family, A− / A+ font size**, live preview, bill settings (step-up for bank/UPI), company change request → master approval.
- **Platform bills and payments** (master): bills made on assign/renew, record payments, dues from admins. This reuses the ledger and bill engines.

**Exit checks:**

- E7 passes.
- The ledger cannot be edited (DB test).
- The isolation sweep covers all the new routes.

---

## Phase 5: Domains, R2, admin's own Supabase

**Tasks:**

- **Custom domains:**
  - The Vercel SDK flow (add → DNS records → verify → active → primary + redirects).
  - Cron checks.
- **R2 storage mode:** provider, `cdn.` domain, per-store quota, and the **switch-mode copy job**.
- **Own Supabase:**
  - The setup wizard (host allow-list, SSL, tests, migrations, bucket).
  - Encrypted keys with versions.
  - `getStoreDb` for own DBs.
  - The `migrate-stores` runner + health card + "writes blocked when behind".
- **Master:** "View as admin" (read-only, banner, 30 minutes, audited).

**Exit checks:**

- E10 passes (mock Vercel).
- The own-DB store passes **the same** E3/E5/E7 tests as a shared store.
- Key rotation test passes.

---

## Phase 6: Polish, hardening, launch

**Tasks:**

- Master dashboard charts (plan income, plan mix, stores near limits).
- Optional **Razorpay payment link** on platform bills (reuse the reference signature checks + idempotent webhook).
- Load test (k6), ZAP baseline, `npm audit`, a review of the audit-log coverage, backup/restore drill on the platform DB.
- Privacy and terms templates, help tips in the panels, an onboarding guide for admins.
- **Launch checklist:**
  - Wildcard DNS, Vercel wildcard domain, MSG91 templates approved.
  - Production secrets set.
  - Cron jobs running.
  - Error alerts.
  - First real store created by the master.

**Exit checks:**

- All E1–E10 pass on the preview deployment.
- No high findings in ZAP or audit.
- The restore drill works.

---

## Risks and how we handle them

| Risk | Plan |
|---|---|
| **Meta/MSG91 template approval** takes time or is refused | Apply for the templates at the start of Phase 3. The "Share on WhatsApp" button works without them. |
| MSG91 document-header payload differs from what we expect | Test it with a real sandbox number early in Phase 3, and keep the sender behind one function. |
| **Own Supabase** projects drift or go down | Versioned migrations, health checks, writes blocked when behind, and a clear "store unavailable" page. Only the master can set them up. |
| Own-DB admins bypass the product limit by writing directly to their DB | The storefront shows at most the limit, and the master sees "over limit" stores. |
| Vercel 4.5 MB request limit | Direct-to-storage uploads (already in the design). |
| Next 16 changes (proxy, caching, CSP) | Read the bundled docs before each phase. Keep `cacheComponents` off until the CSP choice is made. |
| 1 GB fills quickly with 30 MB photos | Re-encode to WebP (about 0.5 MB per photo for all sizes). Originals are not kept by default. |
| Bill rules (GST) misunderstood | Show a sample bill to a CA/accountant before Phase 3 ends. The title can be switched to "Proforma/Estimate". |
| Scope grows | Anything new goes to the "later" list in [01-product-and-roles.md](01-product-and-roles.md#out-of-scope-for-the-first-version-can-be-added-later). |

---

## Things to confirm before Phase 0

1. **Platform domain name** (to replace `yourplatform.com`).
2. **TypeScript** (planned) or JavaScript.
3. **Plan prices** for Monthly / Quarterly / Yearly (the master can change them any time).
4. **The MSG91 account** to use (the existing one from the admin panel, or a new one) and the WhatsApp business number.
5. **Cloudflare account** for R2 + Turnstile.
