# 14 — Testing Plan

## Context

You asked for everything to be **tested end to end**. This app handles money, legal bills and many sellers' private data, so a bug can mean a wrong bill or one store seeing another's customers.

The plan has **5 layers** of tests. They run on every pull request, and a feature is only "done" when its tests pass.

The reference app has only 2 small `node:test` files with pure functions and no test script. This app starts with tests from day one.

---

## 1. Tools

| Layer | Tool | Runs |
|---|---|---|
| Unit | **Vitest** | In memory, < 30 s |
| Integration (DB functions, repos, APIs) | **Vitest** + **local Supabase** (`supabase start`, Docker), fresh schema per run | about 2–4 min |
| End to end | **Playwright** (Chrome + mobile Safari profile) against `next start` with `app.localhost` and `{slug}.localhost` | about 5–10 min |
| Security | ported `scripts/security-check.ts` (from the reference) + **OWASP ZAP baseline** on the preview URL | Pull request + nightly |
| Accessibility / speed | **axe-core** in Playwright, **Lighthouse CI** on the storefront | Pull request |

### Fake outside services (never call real MSG91, Vercel or R2 in tests)

| Service | Test double |
|---|---|
| MSG91 WhatsApp / SMS, email | A **test inbox** (`notify/testSink.ts`) that stores messages in a table. Tests read the OTP from it. |
| Vercel domains API | A mock server with fixed answers (pending → verifying → active) |
| R2 | **MinIO** in Docker (S3-compatible), or the local Supabase storage |
| Turnstile | Cloudflare's official test keys (always pass / always fail) |
| Time | A fake clock (`vi.setSystemTime`) and a `now` argument in `run_subscription_clock(p_now)` |

### Test data

`tests/fixtures/seed.ts` creates:

- 1 master.
- **2 admins with 2 stores**, one shared DB and one "own" DB (a second schema/database in local Supabase).
- Plans: Monthly 30 / Quarterly 50 / Yearly 100.
- Products with 2 levels, customers, and orders.

---

## 2. Unit tests (pure logic, `lib/shared/*`)

| Module | Cases |
|---|---|
| `priceTree.ts` | Inherit through 3 levels, override in the middle, base only, range for cards |
| `gst.ts` | Same/other state, inclusive/exclusive, odd-paise split, 0 % / 28 %, round-off, many rates |
| `amountInWords.ts` | 0, 1, 99, 1,00,000, 12,34,56,789.50 |
| `gstin.ts` | Valid / wrong checksum / wrong format / state code read |
| `periods.ts` | Every row of the period table in [06](06-subscription-plans-and-limits.md#period-maths-calendar-months-india-time), leap year, IST end of day |
| Bill number | Format, ≤ 16 characters, FY change on 1 April |
| `slugPolicy.ts` | Reserved words, bad characters, length |
| Settings patch | Replace / null-delete / keep, `__proto__` blocked (port of the reference `settingsPatch.test.mjs`) |
| Theme | Contrast fix gives ≥ 4.5 : 1; bad colors and fonts are refused |
| Allocation | Oldest-first, partial, over-payment → advance, ageing buckets |
| Quota maths | Reserved + stored vs limit, warning levels |

## 3. Integration tests (real Postgres, real DB functions)

**Concurrency (the bugs that only show under load):**

- `place_order`: 2 buyers take the **last item** at the same time → exactly 1 succeeds, stock = 0, never −1.
- 50 parallel orders → 50 bill numbers, **no gaps, no repeats**.
- A failed order (out of stock) → the number is not used.
- The same idempotency key twice → 1 order.
- `create_product` at **29 / 30** twice at once → exactly 1 succeeds (`PLAN_LIMIT`).
- `reserve_storage` with 10 parallel tickets near the quota → only those that fit get through.
- `record_payment` × 2 at once for one customer → the allocations are right.

**Rules held by the database:**

- UPDATE/DELETE on `ledger_entries` and `audit_log` → error.
- An order item pointing at another store's product → foreign key error (composite keys).
- A plan without `max_products` → CHECK error.
- The RLS check: with the **public (anon) key**, every table returns 0 rows, and writes fail.

**Flows:**

- OTP: expiry, 5 wrong tries → dead, resend wait, the hash is stored (not the code), the per-number/day limit.
- Sessions: logout-all ends other sessions; a paused user's session stops working within 60 s.
- Subscription clock (fake time): active → grace → expired/paused → renew → active; running twice changes nothing; reminders are sent once.
- Smaller plan: `apply_plan_limit` keeps the chosen products and archives the rest with reason `plan_limit`; restore after an upgrade.
- Own-DB migrations: running `migrate-stores` brings a new own DB to the latest version; a broken migration marks the store red and blocks writes.
- Outbox: provider failure → retries → dead → resend; a message is never sent twice.

## 4. Store isolation and role tests (run on every pull request)

**Isolation sweep** (`tests/integration/isolation.test.ts`):

1. Make store **A** and store **B** with the same kinds of data.
2. Read the list of **every API route** from the route files (so new routes are included automatically).
3. Call each route **as admin A** with **B's IDs** → must be **404**.
4. Call each customer route as **customer A1** with **customer A2's order IDs** → must be **404**.
5. Call the storefront of A with B's product slugs → 404.

**Role matrix** (`tests/integration/roles.test.ts`): every route × {no session, customer, admin (own store), admin (other store), master} → the expected 200 / 401 / 403 / 404, kept in one table file.

**Ported security check** (`npm run security:check`):

- Forged or expired cookies.
- A cookie from store A used on store B (refused).
- `x-store-id` header spoofing from outside (ignored).
- A direct request to `/s/*` → 404.
- CORS.
- Security headers present.
- Rate limits answer 429.
- The bill token works only for its own order.

## 5. End-to-end journeys (Playwright)

| # | Journey | Main checks |
|---|---|---|
| E1 | **Master onboards a seller:** login + OTP → create admin (company, GST, address 1/2, mobile, email) → create store → pick the Monthly plan → record payment | Invite in the test inbox; store `draft` → `active` after the invite is accepted |
| E2 | **Admin first setup:** accept invite → OTP mobile + email → password → logo, theme, **font family + A+ size** → bill settings → add a **seller manager** + verify by OTP | The storefront shows the new logo/font/size; the manager is "Verified" |
| E3 | **Product with variations:** SKU, title, description → Color (Red, Blue) → Size → price at the color level and one size → **upload 3 photos to Red, drag the 3rd to first, "Move to last"** → reload | The order is kept; the price hints are right; the 6th photo and a 31 MB file are refused |
| E4 | **Plan limit:** store on Monthly (30) → add 30 products (fast fixture) → the 31st is blocked with the message → admin requests an upgrade → master changes to Yearly → the 31st works | Counter "30 of 30"; then "31 of 100" |
| E5 | **Customer buys:** open `demo.localhost` → home → product → pick color (the gallery changes) → size → add to cart → checkout → OTP → company, GSTIN, address 1/2 → place order | Success page, **bill PDF** downloaded and its text checked (company, GSTIN, number, ₹ total, CGST/SGST); outbox rows for **verified managers only** |
| E6 | **Order history:** customer opens `/orders` → downloads the same bill again → "Order again" | Same bill number and totals as E5 |
| E7 | **Accounts:** admin sees the order "Unpaid" → records a part payment → "Partly paid ₹X left" → records the rest → "Paid" → statement PDF | Running balance right; the dashboard "Money to collect" drops |
| E8 | **Storage limit:** test store with a 5 MB quota → uploads until full | Button disabled + message; the server refuses the ticket anyway |
| E9 | **Expiry:** fake clock past the end date → grace banner, adding products blocked → past grace → storefront "temporarily closed" → master renews → open again | Status changes; no data lost |
| E10 | **Custom domain (mock):** master adds a domain → DNS records shown → the mock turns it active → the store opens on that host | Redis key refreshed; the primary-domain redirect works |

Every E2E test also runs **axe** on each page it visits, and fails on serious accessibility issues.

## 6. Speed and load (before launch, Phase 6)

- **Lighthouse CI** (storefront home + product page, mobile): LCP < 2.5 s, CLS < 0.1, JS < 150 KB gzipped.
- **k6 load test** on preview:
  - 200 shoppers browsing + 20 checkouts per minute on one store.
  - p95 page time < 800 ms, no errors.
  - Bill numbers stay without gaps.

## 7. CI pipeline (GitHub Actions)

```
pull request:
  1. install (npm ci) → lint → typecheck
  2. unit tests
  3. start local Supabase + MinIO → migrations → integration + isolation + role tests
  4. build → next start → Playwright E2E (+ axe) → Lighthouse
  5. security:check, npm audit (high/critical fail), secret scan
main branch / nightly:
  6. ZAP baseline on the preview deployment
```

**The main branch is protected:** all checks must pass before merge.

## 8. Definition of done (every feature)

- [ ] Unit tests for new pure logic.
- [ ] Integration tests for new DB functions or APIs, **including the race case** if the feature changes counts, stock, money or numbers.
- [ ] New API routes are covered by the isolation sweep and the role matrix (automatic, plus expected codes added).
- [ ] An E2E step if the feature is user-facing.
- [ ] Audit log entry for sensitive actions.
- [ ] Zod schema for every input.
- [ ] Works on a phone (375 px) and with the keyboard.
- [ ] Docs in `plans/` updated if the design changed.
