# 05 — Master Admin Panel

## Context

The master admin (platform owner) controls **everything**:

- Sellers (admins) and their company details.
- Stores, domains and databases.
- Storage modes.
- **Subscription plans**.
- Platform payments.

It lives at `app.yourplatform.com/master`, and only `master_admin` can open it (password + OTP on every login).

---

## Menu (sidebar groups)

| Group | Pages |
|---|---|
| **Overview** | Dashboard |
| **Sellers** | Admins · Stores · Domains |
| **Plans & money** | Plans · Subscriptions · Platform payments · Renewal requests |
| **Infrastructure** | Database setup · Storage · Message outbox |
| **System** | Audit log · Platform settings (OTP channel, grace days, platform company + GST, invoice prefix) |

---

## Dashboard

- **Cards:**
  - Active stores.
  - Stores in grace / paused.
  - Plan income this month (recorded payments).
  - **Dues from admins.**
  - Orders today across all stores.
  - Sales this month (from `store_daily_stats`).
- **Lists:**
  - "Expiring in 7 days".
  - "In grace".
  - "Unpaid platform bills".
  - "Domains with DNS errors".
  - "Own DBs behind on migrations".
  - "Stores near the storage limit (≥ 80 %)".
  - "Stores at the product limit".
- **Charts:** plan mix (monthly / quarterly / yearly), plan income by month, and new stores by month.
- Each list item is a link to a filtered list page.

---

## Admins

### List

| Column | Notes |
|---|---|
| Company name, contact name | Search by name, GSTIN, mobile, email |
| Mobile ✔ / Email ✔ | Verified badges |
| Stores (count) | Link to the store list filtered by this admin |
| Plan status | Worst status across their stores (active / grace / paused) |
| Dues | Unpaid platform bills total |
| Status | invited / active / paused / closed |

The list uses **server-side** paging and search: lists will grow large, and the reference DataTable only works in the browser.

### Create / edit admin (form)

Fields (all controlled by the master):

- Company name *, GSTIN (optional; format + checksum check; the state code fills in from the first 2 digits), PAN (optional)
- Address 1 *, Address 2, City *, State * (dropdown with the GST state code), Pincode *
- Contact name *, Mobile * (+91), Email *
- Business mobile / business email for bills (default = contact)

On save:

1. The admin is created with status `invited`.
2. An invite link is sent on WhatsApp + email. It is valid 72 hours, single use, and can be sent again.
3. The audit log records it.

### Admin detail page (tabs)

- **Profile:** company details. There is an "Edit" button, and pending change requests from the admin show as **Approve / Reject**.
- **Stores:** that admin's stores with plan + status.
- **Platform billing:** bills, payments and dues (see [06](06-subscription-plans-and-limits.md#platform-bills-and-payments)).
- **Security:**
  - Active sessions, with "Log out all".
  - Reset password: sends an OTP link; the master never sees or sets a password.
  - Pause / reopen the account.
- **Audit:** this admin's actions.

---

## Stores

### Create store (stepper, about 1 minute)

1. **Basics:** admin, store name, sub-domain (live check: free? reserved?), currency INR, timezone.
2. **Plan:** pick a plan (Monthly / Quarterly / Yearly) → start date → "Payment received now" (record the payment) or "Due by" a date. See [06](06-subscription-plans-and-limits.md).
3. **Data placement:** Platform DB (default) or Admin's own Supabase (opens the [Database setup](#database-setup) wizard).
4. **Storage mode:** Supabase (1 GB, free) or Cloudflare R2 (quota in GB, paid add-on).
5. **Review → Create.**
   - The store is `draft` until the admin has accepted the invite **and** a plan is active.
   - Then it goes `active` by itself.

### Store detail page (tabs)

- **Overview:** status, live link, orders/sales (from stats), product count "X of Y", storage "N MB of 1 GB".
- **Plan:** current subscription, history, buttons: Renew · Change plan · Extend end date · Give extra product slots · Pause/Unpause. All are in [06](06-subscription-plans-and-limits.md).
- **Domains:** see below.
- **Database:** shared or own, schema version, health, "Run migrations now".
- **Storage:** mode, quota, used, "Switch to R2" (copy job, Phase 5).
- **View as admin:** opens the admin panel read-only, with a red banner, ended after 30 minutes and logged.

---

## Domains

Every store gets a **sub-domain** at once: `{slug}.yourplatform.com`. It works through one wildcard DNS record + a wildcard domain on Vercel.

### Add custom domain flow

1. The master (or the admin, by request) types `shop.example.com`.
2. The server **cleans** it (lowercase, punycode, no path or port) and refuses our own domains and IPs.
3. It calls `projectsAddProjectDomain` (Vercel SDK) → saves it with status `pending`.
4. The page shows **DNS records to add** (CNAME for sub-domains, A record for the root domain, plus a TXT record if Vercel asks for ownership proof). Each value has a **Copy** button.
5. **"Check now"** button + cron every 10 minutes.
   - `projectsVerifyProjectDomain` → ownership.
   - `domainsGetDomainConfig` → `misconfigured === false` means DNS points to us.
   - Then the status moves `verifying` → `active`.
6. When active: the "Make primary" option. The other hosts redirect (308) to the primary. `www` ↔ root redirect setup is offered.
7. **Remove** → removed from Vercel, Redis key deleted, status `removed` (kept for history).

| Status | Meaning shown to user |
|---|---|
| pending | "Add these DNS records at your domain provider" |
| verifying | "DNS found, waiting for SSL certificate" |
| active | "Live ✔" |
| error | Plain message + the record that is wrong |

---

## Database setup

The wizard for an **admin's own Supabase**. Technical rules are in [03-database.md](03-database.md#own-supabase-setup-master-admin-wizard).

```
Step 1  Connect      Project URL · Secret key · Postgres connection string
Step 2  Test         ✔ host allowed  ✔ SSL  ✔ key works  ✔ can create tables  ✔ pgcrypto   (latency 84 ms)
Step 3  Set up       Running migrations 0001…0012  ▓▓▓▓▓▓▓▓░░  → bucket "store-media" created
Step 4  Done         Schema v12 · Health ✔ · Keys saved encrypted (…a9F2)
```

- It needs a **step-up OTP**.
- Secrets are never shown again. "Replace keys" asks for new ones.
- If a later migration fails on this DB:
  - The store shows a red badge.
  - Writes are blocked (reads still work).
  - The master sees the error and a **Retry** button.

---

## Storage (per admin / store)

| Setting | Options |
|---|---|
| Mode | **Supabase** (files stay in the Supabase project that holds the store data; **1 GB hard limit**) · **Cloudflare R2** (paid; quota set here, for example 10 / 25 / 50 GB) |
| Quota | Default 1 GB for Supabase. The master can set any value for R2. |
| Keep originals | Off by default. On means the original upload is also kept (uses more quota). |

- The list shows every store with a **usage bar**. Filters: ≥ 80 %, ≥ 95 %, full.
- Full rules: [12-storage-and-quotas.md](12-storage-and-quotas.md).

---

## Plans, subscriptions, platform payments

Full detail in **[06-subscription-plans-and-limits.md](06-subscription-plans-and-limits.md)**. Summary:

- **Plans page:** create and edit Monthly / Quarterly / Yearly plans, each with a **fixed price** and a **product limit** (default 30 / 50 / 100).
- **Subscriptions page:** every store's current plan, end date, days left, products used, and payment status. Actions: renew, change, extend, pause, extra slots.
- **Platform payments:** bills to admins and payments received (cash / UPI / bank / Razorpay link later). Dues per admin.
- **Renewal requests:** requests sent by admins from their "My plan" page.

---

## Message outbox

- A list of WhatsApp / SMS / email messages: status, attempts, last error, and store.
- **Retry** and **Mark dead** buttons.
- Phone numbers are shown masked.
- Filters: failed in the last 24 h, by store, by template.

## Audit log

- Filters: actor, store, action, date range.
- Row detail shows `before` / `after` with secrets masked.
- Export to Excel (this needs a step-up OTP).

## Platform settings

- **Platform company** (printed on bills to admins): name, GSTIN, address, SAC code, invoice prefix.
- **OTP:** main channel WhatsApp or SMS, SMS fallback on or off (reuses the reference `otp_settings` idea), allowed countries.
- **Plans:** grace days (default 7), reminder days (default 7, 3, 1), what happens after grace (pause the storefront).
- **Limits:** order rate limits, OTP limits.
