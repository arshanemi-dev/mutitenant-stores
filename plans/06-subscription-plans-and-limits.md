# 06 — Subscription Plans and Product Limits

## Context

Every store pays the platform a **fixed amount** for a **Monthly, Quarterly or Yearly** plan. The **master admin fully controls** the plans: names, prices, limits, who is on which plan, renewals and payments.

**Every plan always has a product limit:**

| Plan | Period | Default product limit | Price |
|---|---|---|---|
| Monthly | 1 month | **30 products** | Fixed amount set by the master admin |
| Quarterly | 3 months | **50 products** | Fixed amount set by the master admin |
| Yearly | 12 months | **100 products** | Fixed amount set by the master admin |

> **What the limit means:** it is the number of products a store can have **at the same time** while on that plan. It is **not** "30 new products every month". A longer plan gives more room, which rewards longer plans.

---

## 1. What the master admin controls

| Control | Where |
|---|---|
| Create / edit / hide plans (name, period, **fixed price**, GST included or not, **product limit**, features list, sort order) | Master → **Plans** |
| Assign a plan to a store, renew, change plan, extend the end date, pause / unpause | Master → **Subscriptions** / Store → Plan tab |
| Give a store **extra product slots** (+N, reason required) | Store → Plan tab |
| Record plan payments, see dues per admin | Master → **Platform payments** |
| Grace days, reminder days, what happens after grace | Master → Platform settings |

The admin **cannot change their plan alone**. They can only **request** a renewal or change from their "My plan" page.

### Plan rules

- `max_products` is **required and must be > 0**. This is enforced in the database (`NOT NULL CHECK (max_products > 0)`).
- `billing_period` is one of `monthly` (1 month), `quarterly` (3 months) or `yearly` (12 months).
- The price is a fixed whole amount in paise, with GST added on top unless "price includes GST" is ticked.
- The master can make **more than one plan per period** (for example "Monthly Basic 30" and "Monthly Plus 60"). The 3 defaults are only the starting set.
- A plan that is used by any subscription **cannot be deleted**, only **hidden** (`archived_at`). Hidden plans can't be picked for new subscriptions.
- The plan list shows a helper "= ₹X per month" so plans are easy to compare.

### Editing a plan never surprises running stores

- When a subscription starts, it saves a **snapshot**: plan name, period, price and product limit.
- If the master later edits the plan's price or limit, **running subscriptions keep their snapshot** until their next renewal.
- The master can press **"Apply new limit to current subscribers now"** (step-up OTP). This updates the snapshots of running subscriptions:
  - If the limit went **up**: stores get more room at once.
  - If it went **down**: stores now over the limit go through the [smaller plan flow](#4-moving-to-a-smaller-plan).

---

## 2. Counting products

| Question | Answer |
|---|---|
| Does a product with 5 colors × 6 sizes count as 30? | **No. One product = 1**, however many colors or sizes it has. |
| Do draft products count? | **Yes.** Every product that is not archived counts (`active` + `draft`). |
| Do archived products count? | **No.** Archiving frees a slot, and restoring needs a free slot. |
| Does deleting free a slot? | Yes. |
| Does "Duplicate product" count? | Yes, it is a new product. |

**Effective limit** = `subscription.max_products` (snapshot) **+** `stores.extra_product_slots`.

### Where the limit is checked

The checks happen **on the server, never only in the browser**:

| Action | Check |
|---|---|
| Create product | DB function `create_product(..., p_max_products)` |
| Duplicate product | Same function |
| Restore archived product(s) | `restore_products(..., p_max_products)`. Restores what fits and reports the rest. |
| Excel import | The preview shows "10 slots free: the first 10 rows will be added, 30 rows skipped (plan limit)". The import adds rows in file order up to the limit and gives a downloadable report of the skipped rows. |
| API / any other path | All go through the same DB functions |

**No race:** the DB functions lock the store's `store_settings` row (`SELECT … FOR UPDATE`) before counting. With 29 of 30 used and two "Create" clicks at the same moment, **only one** product is made. The other gets the error `PLAN_LIMIT`.

### Safety net on the storefront

- An admin with their **own Supabase** holds the keys and could insert rows directly, outside our app.
- So the **storefront never shows more than the effective limit** of active products. It shows them in the admin's order (`position`), and extra rows are simply not shown.
- The nightly stats job writes `products_count`. Stores over their limit appear in the master dashboard list "Stores over product limit".

---

## 3. What the admin sees

### Products page header

```
Products                                    [ Import ]  [ + Add product ]
Plan: Monthly · 27 of 30 products used  ▓▓▓▓▓▓▓▓▓░  3 left
```

- At **80 %**: a yellow note "You are close to your plan limit".
- At **100 %**:
  - "Add product", "Duplicate" and "Import" are **disabled**, with a short reason.
  - Two buttons appear: **"Archive a product to free a slot"** and **"Request bigger plan"**.
- If the server still answers `PLAN_LIMIT` (for example from another open tab), a toast says: "Your plan allows 30 products. Archive one or request a bigger plan."

### "My plan" page (`/admin/{store}/plan`)

| Block | Content |
|---|---|
| Current plan | Name, period, price paid, start date, **end date**, **days left** (red when ≤ 7) |
| Usage | Products **X of Y** (with extra slots shown separately), storage **N MB of 1 GB** |
| Status | Active / Grace (ends on …) / Paused |
| Actions | **Request renewal** · **Request plan change** (shows all public plans with price, limit and "= ₹X per month") |
| History | Past subscriptions, platform bills (PDF download), payments, balance due |

A request creates a `plan_change_requests` row. The master sees it on the dashboard and gets a WhatsApp/email note.

---

## 4. Moving to a smaller plan

Example: a store has **72 products** on Yearly (100) and moves to Monthly (30).

1. When the master schedules the change, the admin is told: "From {date} your plan allows 30 products. Choose which 30 stay."
2. The admin opens a **"Choose products to keep"** screen: a list with checkboxes and a "30 of 30 chosen" counter, sortable by sales, last updated, or name.
3. On the start date, `apply_plan_limit()`:
   - Keeps the chosen 30. If the admin chose nothing, it keeps the **30 most recently updated** products.
   - Archives the rest with `archived_reason = 'plan_limit'`.
4. **Nothing is deleted.** Photos and stock stay. Archived products drop out of the storefront and the count.
5. After an upgrade, the Products page offers: **"Restore 42 products archived by plan limit"**. One click restores as many as now fit.

---

## 5. Subscription life cycle

```
            assign / renew                         end date passes, no renewal
 (none) ───────────────► active ──────────────────────────────► grace ──────────────► expired
                            ▲   renew early → "scheduled" sub         │  grace ends        │
                            │   starts the day after end date         │                    ▼
                            └─────────────── renew (any time) ◄───────┴──────────── store paused
```

| Store state | Storefront | New orders | Add / restore products | Edit products & settings | Orders, accounts, bills | "My plan" |
|---|---|---|---|---|---|---|
| **active** | Live | ✅ | ✅ (within limit) | ✅ | ✅ | ✅ |
| **grace** (default 7 days) | Live + nothing shown to buyers | ✅ | ❌ | ✅ | ✅ | ✅ red banner |
| **paused** | "Store is temporarily closed" page | ❌ | ❌ | ❌ (read-only) | ✅ view, update status, record payments, download bills | ✅ |
| **suspended** (master, for abuse) | Closed page | ❌ | ❌ | ❌ | read-only | ✅ |

- **No data is ever deleted** when a plan ends.
- A paused store opens again the moment a new subscription becomes active.

### The subscription clock

The cron job `/api/cron/subscriptions` runs **every hour** and calls `run_subscription_clock(now)`. Each step only moves rows from one state to the next, so running it twice does no harm:

1. `scheduled` subscriptions whose `starts_at ≤ now` → `active` (run the smaller-plan flow if needed).
2. `active` subscriptions whose `ends_at < now` → `grace`, with `grace_ends_at = ends_at + grace days`.
3. `grace` subscriptions whose `grace_ends_at < now` → `expired`. The store becomes `paused`.
4. Store status is kept in step with the subscription. The Redis domain key is cleared so the storefront changes at once.
5. **Reminders** (once each, kept in the outbox with an idempotency key `remind:{sub}:{days}`): 7, 3 and 1 days before the end, on the day grace starts, and 1 day before the pause. They go to the admin (WhatsApp + email) and to the master dashboard.

### Period maths (calendar months, India time)

- The **start** is a date (00:00 IST).
- The **end** is the day **before the same date N months later**, at 23:59:59 IST.
- If that date doesn't exist, the plan ends on the **last day** of that month.

| Start | Monthly ends | Quarterly ends | Yearly ends |
|---|---|---|---|
| 15 Jan | 14 Feb | 14 Apr | 14 Jan next year |
| 31 Jan | 28 Feb (29 in a leap year) | 30 Apr | 30 Jan next year |
| 30 Apr | 29 May | 29 Jul | 29 Apr next year |

This lives in `lib/shared/periods.ts`, with unit tests for every row above and for leap years.

---

## 6. Renew, change, extend

| Action | What happens |
|---|---|
| **Renew** (same plan) | A new subscription starts the **day after** the current one ends (status `scheduled`). If the store is already in grace or paused, it starts **today**. |
| **Upgrade now** | The new subscription starts today. The old one becomes `cancelled`. **No automatic pro-rata:** the master types a **discount** on the new bill. A helper suggests "unused value ≈ ₹N" (unused days × daily price), but the master decides. |
| **Change at renewal** | Like Renew, but with a different plan. If the new limit is smaller, the [smaller plan flow](#4-moving-to-a-smaller-plan) runs. |
| **Extend end date** | The master moves `ends_at` (reason required, step-up OTP, logged), for example for a goodwill extension. |
| **Extra product slots** | `stores.extra_product_slots += N` (reason required, logged). They stay until the master removes them. |
| **Pause / unpause** | The master can pause any store at any time (for example for unpaid dues), with a reason. |

---

## Platform bills and payments

Bills from the **platform to the admin** for plans. These are separate from the store's own bills to its customers.

- **When made:** whenever the master assigns, renews or changes a plan.
- **Number:** `{PLATFORM_PREFIX}/{FY}/{seq}` (for example `PLT/26-27/00042`), from `next_platform_invoice_no()`, with no gaps and reset each financial year (April–March).
- **Content:**
  - **Seller:** the platform company + GSTIN (from platform settings).
  - **Buyer:** the admin's company + GSTIN.
  - **Line:** "{Plan name} — {start} to {end}" with the SAC code from settings, the fixed price and any discount.
  - **Tax:** GST, split CGST + SGST if same state, otherwise IGST.
  - The total.
- **PDF:** made by the **same bill engine** as store bills ([10-bills-and-whatsapp.md](10-bills-and-whatsapp.md)) and sent to the admin on WhatsApp + email.
- **Payments:**
  - The master records the amount, mode (cash / UPI / bank / cheque), reference and date. The payment is allocated to the oldest unpaid platform bill first.
  - The subscription's `payment_status` updates (unpaid / partly paid / paid).
- **Unpaid plan:** the store still works (the master chose "Due by {date}"). Unpaid bills appear in "Dues from admins". The optional setting **"Auto-pause when a plan bill is unpaid N days after the due date"** is **off** by default.
- **Later (Phase 6):** a **Razorpay payment link** on the bill, so admins can pay online. It reuses the reference `lib/razorpay.js` signature checks plus webhook idempotency.

---

## 7. Master screens

### Plans

| Column | |
|---|---|
| Name · Period | Monthly / Quarterly / Yearly |
| Price | Fixed amount (+ GST or incl.), "= ₹X per month" |
| Product limit | 30 / 50 / 100 … |
| Stores on this plan | count |
| Visible | Public / Hidden |

The form fields are name, period, price, GST included, product limit, features, and visible. Saving logs before/after to the audit log. Changing a price or limit needs a step-up OTP.

### Subscriptions

Filters: Expiring in 7 days · In grace · Paused · Unpaid · Over product limit · By plan.

Columns: Store · Admin · Plan · Start · End · Days left · Products X/Y · Payment status · Actions (Renew · Change · Extend · Extra slots · Pause).

---

## 8. Edge cases

| Case | Result |
|---|---|
| Store has no active plan (draft) | No product creation: "Your store needs an active plan" |
| Two tabs create a product at 29/30 | One succeeds, one gets `PLAN_LIMIT` (DB lock) |
| Import 40 rows with 10 free slots | 10 added in file order, 30 listed as skipped in the report |
| Master lowers the Monthly limit from 30 to 25 | Running stores keep 30 until renewal, unless "apply now" is pressed |
| Store in grace tries to restore archived products | Refused: "Renew your plan to add or restore products" |
| Renew while paused | The new subscription starts today, the store goes active at once, and the Redis key is cleared |
| Own-DB admin inserts 200 products directly | The storefront shows the first N by position, and the master sees "over limit" |
| Plan ends on 31 Jan | See the period table. Unit tests cover month ends and leap years |

---

## 9. Tests (added to [14-testing-plan.md](14-testing-plan.md))

- **Unit:**
  - `periods.ts`: every row of the period table, leap years, IST end of day.
  - Effective limit maths.
  - "= ₹X per month" helper.
- **Integration:**
  - `create_product` race at 29/30: exactly one succeeds.
  - Import with partial fit.
  - `apply_plan_limit` keeps the chosen IDs and archives the rest with reason `plan_limit`.
  - Restore after an upgrade.
  - `run_subscription_clock` with a fake clock: active → grace → expired/paused → renew → active. Running it twice changes nothing.
  - A master plan edit doesn't change the running snapshot, while "apply now" does.
- **Role matrix:**
  - An admin can't call any plan, subscription or extra-slot API (403).
  - An admin can only read their own "My plan".
- **E2E:** the master creates the plans, then a store on Monthly (30). The admin adds 30 products, and the 31st is blocked with a clear message. The admin requests an upgrade, the master changes it to Yearly, and the admin can add more.
