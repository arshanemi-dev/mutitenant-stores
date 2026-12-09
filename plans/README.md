# Multi-tenant Stores: Plans (start here)

A **store platform** (like Dukaan) for wholesale / B2B sellers, built as **one new Next.js 16 app**.

- The **master admin** creates sellers (admins) and their stores, domains, databases, storage and **subscription plans**.
- Each **admin** runs a store: products with Color → Size variations, orders, customers, accounts and sales.
- **Customers** open the store on its domain, log in with an OTP, check out with their business details, and get a **GST bill PDF**. The bill goes **automatically on WhatsApp** to the seller's verified managers.

The reference for login, roles and panel style is `arshanemi-admin-pannels`. **This app is new code**: we reuse ideas and small pure helpers, and fix the reference's weak spots ([04-security.md](04-security.md#weak-spots-in-the-reference-app-that-this-app-must-not-copy)).

Status: **Planning**. No app code yet. Updated 2026-12-08.

---

## Decisions

| Topic | Decision |
|---|---|
| Roles | `master_admin`, `admin`, `customer` (the "users" role). Seller managers are WhatsApp numbers with no login. |
| Admin accounts | Created **only by the master admin** (invite → OTP mobile + email → password) |
| Who can order | **Anyone.** OTP at checkout makes the customer account. The admin can also add customers. |
| Payment at checkout | **None.** The admin records payments in **Accounts** (dues tracking). |
| Bill on WhatsApp | **Automatic** to verified seller managers (MSG91 WhatsApp Business API) **+** a "Share on WhatsApp" button |
| Subscription plans | **Monthly / Quarterly / Yearly**, **fixed prices**, **fully controlled by the master**. Product limit **30 / 50 / 100** (at the same time, not per month). |
| Data placement | Platform Supabase (default) **or** the admin's own Supabase (same schema) |
| Storage | **Supabase 1 GB hard limit** (free) **or** **Cloudflare R2** (paid, master sets the quota) |
| Stack | Next.js 16, React 19, **TypeScript**, Tailwind v4, Supabase, Upstash Redis, Vercel, MSG91, jsPDF, sharp, dnd-kit |
| Domains | `app.yourplatform.com` (panels), `{slug}.yourplatform.com` and custom domains (stores) |

`yourplatform.com` is a placeholder for the real domain.

---

## Documents

| # | Document | What's inside |
|---|---|---|
| 01 | [Product and roles](01-product-and-roles.md) | The 3 roles, permission table, main journeys, out of scope |
| 02 | [Architecture](02-architecture.md) | Stack, hosts, `proxy.ts` routing, where data lives, caching, jobs, folders, env |
| 03 | [Database](03-database.md) | All tables, DB functions, migrations, own-Supabase setup |
| 04 | [Security](04-security.md) | Sessions, OTP, store isolation, uploads, secrets, CSP/CSRF, audit, reference fixes |
| 05 | [Master admin panel](05-master-admin-panel.md) | Admins, stores, domains, database setup, storage, outbox, audit |
| 06 | [Subscription plans and limits](06-subscription-plans-and-limits.md) | Monthly/Quarterly/Yearly plans, product limits, grace/pause, platform bills |
| 07 | [Admin panel](07-admin-panel.md) | Dashboard, orders, customers, inventory, sales, settings, seller managers |
| 08 | [Product catalog](08-product-catalog.md) | Fields, variation tree, price at every level, photos (5 / 30 MB / drag-drop) |
| 09 | [Storefront](09-storefront.md) | Home, product, company page, cart, OTP login, checkout, order history |
| 10 | [Bills and WhatsApp](10-bills-and-whatsapp.md) | Safe order placing, bill number, GST maths, PDF layout, WhatsApp sending |
| 11 | [Accounts and dues](11-accounts-and-dues.md) | Customer ledger, record payment, paid/unpaid, dues, statements |
| 12 | [Storage and quotas](12-storage-and-quotas.md) | Supabase vs R2, 1 GB block, upload pipeline, image processing |
| 13 | [UI / UX design](13-ui-ux-design.md) | Design rules, components, theme tokens, fonts, wireframes |
| 14 | [Testing plan](14-testing-plan.md) | Unit, integration, isolation, role matrix, E2E journeys, CI |
| 15 | [Roadmap](15-roadmap.md) | Phases 0–6, exit checks, risks, things to confirm |

---

## Requirement checklist

Every point from the original request and where it is covered.

### Roles and master admin

| ✔ | Requirement | Covered in |
|---|---|---|
| ✔ | 3 roles: master_admin, admin, users | [01 · The 3 roles](01-product-and-roles.md#the-3-roles) |
| ✔ | Master sees all admins, their domains and payments | [05 · Dashboard](05-master-admin-panel.md#dashboard), [05 · Admins](05-master-admin-panel.md#admins) |
| ✔ | Master controls admin details: Company, GST, Address 1, Address 2, Mobile, Email | [05 · Create / edit admin](05-master-admin-panel.md#create--edit-admin-form) |
| ✔ | Master creates stores and assigns domains | [05 · Stores](05-master-admin-panel.md#stores), [05 · Domains](05-master-admin-panel.md#domains) |
| ✔ | Master sets up the database smartly (platform DB or own Supabase) | [05 · Database setup](05-master-admin-panel.md#database-setup), [03 · Own Supabase setup](03-database.md#own-supabase-setup-master-admin-wizard) |
| ✔ | Per-admin storage: our Cloudflare (paid) or their Supabase with a 1 GB limit, uploads blocked after that | [12 · Storage and quotas](12-storage-and-quotas.md#2-warnings-and-the-block) |
| ✔ | **Plans: Monthly / Quarterly / Yearly, fixed amounts, fully controlled by the master** | [06 · What the master controls](06-subscription-plans-and-limits.md#1-what-the-master-admin-controls) |
| ✔ | **Product limit in every plan: Monthly 30, Quarterly 50, Yearly 100** | [06 · Counting products](06-subscription-plans-and-limits.md#2-counting-products) |

### Admin panel

| ✔ | Requirement | Covered in |
|---|---|---|
| ✔ | Admin creates users (customers) | [07 · Customers](07-admin-panel.md#customers) |
| ✔ | Orders management | [07 · Orders](07-admin-panel.md#orders) |
| ✔ | Total sales management | [07 · Sales](07-admin-panel.md#sales-reports) |
| ✔ | All kinds of product creation + inventory management | [08 · Product catalog](08-product-catalog.md), [08 · Stock](08-product-catalog.md#5-stock) |
| ✔ | Product SKU, title, description | [08 · Product fields](08-product-catalog.md#1-product-fields) |
| ✔ | Multi-level variation tree, default Color and Size | [08 · Variation tree](08-product-catalog.md#2-variation-tree-multi-level) |
| ✔ | Price can be set at every level | [08 · Price at every level](08-product-catalog.md#3-price-at-every-level) |
| ✔ | Only the 1st level (Color) has photos: upload, delete, drag-drop, move first/last, max 5, 30 MB each | [08 · Photos](08-product-catalog.md#4-photos-only-on-level-1-values-usually-color), [12 · Upload pipeline](12-storage-and-quotas.md#upload-pipeline) |
| ✔ | Admin adds seller-manager numbers; admin's and managers' numbers verified first | [07 · Seller managers](07-admin-panel.md#seller-managers), [10 · Verifying numbers](10-bills-and-whatsapp.md#verifying-numbers-before-they-get-bills) |
| ✔ | Settings: store name, logo, themes, font family, font size up/down | [07 · Settings](07-admin-panel.md#theme--fonts), [13 · Theme tokens](13-ui-ux-design.md#4-design-tokens-and-per-store-theme) |
| ✔ | Accounts panel: mark payments done or not, money still to come from each customer | [11 · Accounts and dues](11-accounts-and-dues.md) |

### Storefront and bills

| ✔ | Requirement | Covered in |
|---|---|---|
| ✔ | Store opens directly on its domain with its catalog | [02 · Request flow](02-architecture.md#request-flow-proxyts), [09 · Pages](09-storefront.md#pages) |
| ✔ | Website: home page, company details page, order history | [09 · Home](09-storefront.md#home), [09 · Company details](09-storefront.md#company-details-page), [09 · Order history](09-storefront.md#order-history) |
| ✔ | Login with mobile or email + OTP, no signup | [09 · Login](09-storefront.md#login-otp-only-no-signup), [04 · OTP rules](04-security.md#3-otp-rules) |
| ✔ | Add to cart → checkout with company name, address, GST and everything | [09 · Checkout](09-storefront.md#checkout-one-page-4-steps) |
| ✔ | Bill PDF with the admin's company name and GST | [10 · PDF layout](10-bills-and-whatsapp.md#pdf-layout-a4), [10 · GST maths](10-bills-and-whatsapp.md#gst-maths-libsharedgstts) |
| ✔ | Bill sent directly to the seller managers' WhatsApp numbers | [10 · WhatsApp](10-bills-and-whatsapp.md#whatsapp-sending-the-bill-automatically) |
| ✔ | Bills also from order history | [09 · Order history](09-storefront.md#order-history), [10 · Where bills can be opened](10-bills-and-whatsapp.md#where-bills-can-be-opened) |

### Quality

| ✔ | Requirement | Covered in |
|---|---|---|
| ✔ | High-level security | [04 · Security](04-security.md) |
| ✔ | Everything tested end to end | [14 · Testing plan](14-testing-plan.md), [14 · E2E journeys](14-testing-plan.md#5-end-to-end-journeys-playwright) |
| ✔ | Professional, smart UI/UX | [13 · UI / UX design](13-ui-ux-design.md) |
| ✔ | Scalable, pro-level structure | [02 · Folder structure](02-architecture.md#folder-structure), [03 · Database](03-database.md) |

---

## Word list

| Word | Meaning here |
|---|---|
| **Store / tenant** | One seller's shop. Every store-data row has `store_id`. |
| **Surface** | One of the 3 faces of the app: panels (`app.`), storefront (store domains), CDN |
| **Level / node** | A variation level (Color, Size) / one value in the tree (Red, XL) |
| **Leaf / sellable item** | The last-level node. It has stock and its own SKU. |
| **Snapshot** | A copy of prices and company details saved with an order or subscription, so it never changes later |
| **Outbox** | A table of messages to send, with retries |
| **Step-up OTP** | An extra OTP for risky actions even when you are logged in |
| **Grace** | Days after a plan ends when the store still sells but can't add products |
| **Paise** | Money is stored as whole paise (₹1 = 100 paise) to avoid rounding errors |
| **Idempotency key** | A one-time ID that makes "press twice" count as once |

## Reference code to reuse (ideas / small helpers)

From `arshanemi-admin-pannels`:

| Area | Files |
|---|---|
| Login and roles | `lib/permissions.js` (`NAV_CONFIG`, `isPathAllowed`), `lib/authRedirect.js` (`safePath`) |
| OTP and messages | `lib/otp.js` (`generateOTP`, `normalizeMobile`), `lib/otpDelivery.js`, `lib/sms.js`, `lib/whatsapp.js`, `lib/mailer.js` |
| Bills and payments | `lib/invoicePdf.js` (`amountInWords`, tax split), `lib/billing.js` (`GSTIN_REGEX`), `lib/razorpay.js` |
| Settings and theme | `lib/settingsPatch.js`, `lib/themeVars.js`, `lib/themeContrast.js`, `data/themeEditorConfig.js` |
| UI and checks | `lib/sanitizeHtml.js`, `lib/env.js`, `components/admin/*`, `scripts/security-check.mjs` |
