# 04 — Security

## Context

This platform holds **other people's businesses**: their customers' phone numbers, GST numbers, orders and money records. One store must **never** see another store's data. One stolen login must not open everything.

This doc lists the rules every feature must follow. [14-testing-plan.md](14-testing-plan.md) has tests for each rule.

---

## 1. Sessions (all roles)

| Rule | Detail |
|---|---|
| **Random session ID, not a JWT in the browser** | 32 random bytes in an `httpOnly`, `Secure`, `SameSite=Lax` cookie with the **`__Host-` prefix** (host-only, path `/`). The DB keeps only the **SHA-256 hash** (`sessions.id_hash`). |
| **Every session can be cancelled** | Logout, "log out all devices", password change, pause of a user or store → `revoked_at` is set. This takes effect at once (Redis cache max 60 s). |
| **New ID after login** | A new session is made after every login and step-up, so no session fixation. |
| **No tokens in localStorage** | The reference app copies tokens to localStorage. We don't. JavaScript can never read the session. |
| **Separate cookies per surface** | `__Host-ps` on `app.` for panels, and `__Host-cs` on each store host for customers. A cookie never covers `.yourplatform.com`. |
| **Lifetimes** | master_admin: 30 min idle / 12 h max · admin: 24 h idle / 30 days max · customer: 90 days idle |
| **Step-up for risky actions** | A fresh OTP (valid 10 min) is needed for: changing DB credentials, deleting or pausing a store, changing bank/UPI details on bills, adding a seller manager, changing a plan price, and exporting all customers. |

## 2. Passwords (master_admin and admin only)

- bcrypt with cost 12 (the reference uses bcryptjs).
- At least 10 characters, checked against a list of common passwords.
- Login limits:
  - **5 wrong tries** → 15-minute lock on that account.
  - Plus a per-IP limit in Redis.
  - The error never says whether the email exists.
- **Master admin always needs an OTP after the password.** The OTP challenge is **bound** to that password step through a `bound_to` challenge ID. (In the reference, the two steps are not linked.)
- An admin needs an OTP on a **new device** (a device cookie it hasn't seen before) or after 30 days.
- Forgot password works by OTP. The reset token is **single-use**, lives 10 minutes and travels in a POST body, **never in the URL** (the reference puts it in the query string, where analytics can capture it).

## 3. OTP rules

| Rule | Value |
|---|---|
| Code | 6 digits, made with `crypto.randomInt` |
| Stored as | `HMAC-SHA256(OTP_HMAC_SECRET, challengeId + code)`. **Never plain text** (the reference stores plain codes). |
| Compare | `crypto.timingSafeEqual` |
| Expiry | 5 min (mobile/WhatsApp), 10 min (email) |
| Wrong tries | **5 per challenge**, counted with one atomic `UPDATE … SET attempts = attempts + 1 … RETURNING`. Then the challenge is dead. |
| Resend | Wait 30 s. At most 5 sends per number per hour and 10 per day (Redis). |
| Per IP | At most 20 sends per hour, then Turnstile is required. |
| Bot check | **Cloudflare Turnstile** on every "send OTP" from a storefront |
| Countries | **India (+91) only** by default. The master can add more. This stops SMS pumping fraud. |
| No leaks | "If this number is registered, a code was sent" on panel login. The storefront can say less, because anyone can become a customer there. |
| Fail closed | If Redis or the DB is down, **OTP sending stops** (the reference lets it through). |
| Channels | WhatsApp first, then SMS if the master turns fallback on, or email. This reuses the `lib/otpDelivery.js` order of steps. |

## 4. Store data isolation (most important)

Four layers. Each one alone would stop most mistakes, and together they make leaks very unlikely.

1. **The store ID comes only from the server.**
   - Storefront: from the host → `proxy.ts` → the store layout checks it again.
   - Admin panel: from the URL `[store]` **plus** a check that `stores.admin_id = session.user_id`.
   - It is **never** taken from a form or a JSON body.
2. **Repository functions always filter by store.** `repos/*.ts` functions take `storeId` first and add `.eq('store_id', storeId)`. Route files can't import the DB client directly (an ESLint rule blocks it).
3. **The database refuses mixed rows.** Composite keys `UNIQUE(store_id, id)` + `FOREIGN KEY (store_id, x_id)` mean an order item can't point at another store's product, even through a bug.
4. **An automatic test** sets up store A and store B, then calls **every** list/detail/update API as A with B's IDs. The only allowed answer is 404. This test runs in CI on every pull request.

Also:

- Customers only see their own orders: every customer query adds `customer_id = session.subject_id`.
- IDs are UUIDs (not guessable). On top of that, every detail page checks ownership. **Being hard to guess is not the protection.**
- 404 (not 403) for another store's records, so we don't even confirm the record exists.

## 5. Role checks

- `lib/server/auth/guards.ts` has helpers:
  - `requireMaster()`
  - `requireStoreAdmin(storeSlug)` → `{ user, store }`
  - `requireCustomer(store)` → `{ customer }`
- **Every route handler and server action calls a guard on its first line.** The Next docs say proxy-only checks can silently disappear when matchers change.
- The menu comes from one `NAV_CONFIG` (the reference `lib/permissions.js` idea). The server only sends the menu items the role may see.
- **"View as admin"** (master only):
  - Read-only.
  - A red banner shows on every page.
  - It ends after 30 minutes.
  - Start and end are written to `audit_log`.

## 6. Input and output

- **Every API input is checked with a zod schema** (types, lengths, enums), and unknown fields are rejected.
- **Text checks:**
  - GSTIN: format + checksum.
  - Mobile: E.164 format.
  - Pincode: 6 digits.
  - Prices: whole paise only, ≥ 0.
  - Quantities: whole numbers, 1–100000.
- **Product description:**
  - Stored as HTML that has been **cleaned on the server** with an allow-list: p, b, i, u, ul, ol, li, h3, h4, a with http/https only, br.
  - Links get `rel="noopener nofollow ugc"`.
  - This reuses the idea of the reference `lib/sanitizeHtml.js`.
- React escapes everything else. `dangerouslySetInnerHTML` is **only** used for cleaned descriptions.
- **Settings JSON** (theme, bill settings) is checked with zod, merged with the reference `applyPreferencesPatch` idea (`__proto__`/`constructor` keys blocked), and has a size limit (32 KB).
- **CSS values from theme settings** (colors, font names) must match strict patterns (`#RRGGBB`, a font from our list), so nobody can inject CSS.

## 7. CSRF

- Cookies are `SameSite=Lax`.
- **Every non-GET API checks the `Origin` header** against the request host (the reference has no Origin check).
- Server actions have the framework's own origin check.
- No state change ever happens on GET.

## Content Security Policy

| Surface | Policy |
|---|---|
| Panels (`app.`) | **Nonce-based CSP** made in `proxy.ts`: `script-src 'self' 'nonce-…' 'strict-dynamic'`, `frame-ancestors 'none'`, `object-src 'none'`, `base-uri 'none'`. Panels are dynamic anyway. |
| Storefront | A nonce CSP would make every store page dynamic (Next docs: nonces need dynamic rendering, and ISR is turned off). **Phase 0 decision:** try the **experimental SRI** (hash-based) option so pages stay cached. If it isn't stable, use a strict non-nonce CSP (`script-src 'self'`, no third-party scripts) plus all the other headers. |

Other headers on every response:

- `Strict-Transport-Security: max-age=63072000; includeSubDomains; preload` (only on our domains)
- `X-Content-Type-Options: nosniff`
- `Referrer-Policy: strict-origin-when-cross-origin`. The bill page (`/bill/[token]`) uses `no-referrer` instead.
- `Permissions-Policy: camera=(), microphone=(), geolocation=()`

## 8. Uploads

Full flow in [12-storage-and-quotas.md](12-storage-and-quotas.md).

- **Before upload:**
  - The server gives a **short-lived signed URL** (2 min) for **one exact path** with a random name.
  - Only after it checks role, photo count (≤ 5), size (≤ 30 MB), type and quota.
- **After upload:**
  - The server reads the **real bytes** ("magic bytes"), so JPEG/PNG/WebP/HEIC/AVIF only. The file name or browser type is not trusted.
  - sharp **re-encodes** the image. This removes hidden scripts in "polyglot" files and strips EXIF/GPS.
- **Raw uploads** go to a **private** prefix and are deleted after processing. Only processed WebP files are public.
- SVG is **not allowed** (it can carry scripts).

## 9. Secrets

- **Own Supabase keys** are encrypted with AES-256-GCM:
  - Random 12-byte IV.
  - The key version is stored with the value.
  - They are decrypted only inside `getStoreDb()` and never logged or returned to the browser.
- `DATA_ENCRYPTION_KEYS` holds several versions, so we can **rotate keys**: new writes use the newest one, and a script re-encrypts old rows.
- **SSRF protection:** user-given URLs (own Supabase URL) must match an allow-list of hosts. The DNS answer must not be a private IP.
- **Bill share links:**
  - The token is 32 random bytes (base64url); only its hash is stored.
  - It can be cancelled.
  - Pages under `/bill/*` set `noindex` and are kept out of analytics.
- `.env` files are never committed (`.gitignore` already blocks them). CI runs a secret scanner.
- SMTP uses **verified TLS**. The reference turns off certificate checks (`rejectUnauthorized:false`), and we won't copy that.

## 10. Money and orders

- **Prices, tax and totals are always recalculated on the server** from the DB. The browser's numbers are only for display.
- The **idempotency key** (made by the checkout page, unique per store) means a double click or a retry gives **one** order.
- **Stock, bill number and ledger** change in **one DB transaction** (`place_order`).
- **Rate limits on orders:** 10 orders per customer per hour and 50 per IP per hour, per store (the master can change these).

## 11. Audit log

`audit_log` is insert-only (a trigger blocks UPDATE and DELETE). It is written for:

- **Logins:** login, failed login, lock, logout-all, step-up, "view as admin".
- **Master actions:** admin/store create, edit, pause; domain changes; DB setup; storage mode; plan price/limit changes; subscription changes; extra product slots.
- **Store setup changes:** bill/bank settings, seller managers, theme.
- **Money:** payments recorded or voided, credit notes, order status changes, stock adjustments, bulk imports and exports.

Each row keeps `before` and `after` JSON (secrets are masked).

- The master sees all rows.
- An admin sees only their own store's rows.

## 12. Privacy (India DPDP Act basics)

- Every store has a **privacy page** (a template with the admin's company name).
- Customer data **export and delete on request**:
  - The admin runs it.
  - The customer row is anonymised.
  - Bills keep their legal snapshot.
- Logs never hold OTP codes, full phone numbers (masked `+91******3210`), GSTIN, addresses or tokens.
- WhatsApp consent: seller managers verify by OTP, and the consent time is stored.

## 13. Abuse and availability

- **Rate limits in Redis:**
  - Login, OTP send/verify, checkout, search and upload tickets.
  - Per account **and** per IP.
- **Failure handling:**
  - Fail **closed** on login, OTP and money paths.
  - Fail **open** only on non-security reads (for example, a cache miss falls back to the DB).
- A broken own DB only breaks **that** store. Its storefront shows a friendly "temporarily unavailable" page, and the master sees an alert.

---

## Weak spots in the reference app that this app must NOT copy

| # | Reference app (today) | New app |
|---|---|---|
| 1 | Access and refresh tokens copied to **localStorage** | httpOnly `__Host-` cookie only |
| 2 | Refresh token never rotated or revoked | DB sessions, cancellable at once |
| 3 | OTP stored in **plain text**, `!==` compare, attempt counter not atomic | HMAC hash, constant-time compare, atomic counter |
| 4 | Staff OTP step not bound to the password step | `bound_to` challenge ID |
| 5 | Reset token can be reused and travels in the URL | Single-use, POST body only |
| 6 | Rate limits in memory (per server copy) | Redis, shared |
| 7 | OTP log and live account check **fail open** when the DB is down | Fail closed |
| 8 | No script CSP, no Origin check | Nonce CSP (panels), Origin check on all writes |
| 9 | Role column has no CHECK, store scoping is done by hand in each route | CHECK constraints, repo layer, composite keys, isolation test |
| 10 | SQL migrations pasted by hand, no record | Versioned runner + `_platform_migrations` |
| 11 | SMTP TLS not verified | Verified TLS |
| 12 | `layout_settings` has a **public read** policy | RLS on, no anon policies anywhere |

> **Action for the current admin panel (separate from this project):** check the live Supabase policy on `layout_settings`. It may let anyone with the public key read leads and settings.

---

## Release checklist (each phase)

- [ ] `npm run security:check` passes. This is ported from the reference `scripts/security-check.mjs`: forged/expired cookies, role escalation, CORS, headers, rate limits.
- [ ] The store isolation test passes.
- [ ] The role matrix test passes.
- [ ] `npm audit --omit=dev` shows no high or critical issues.
- [ ] The OWASP ZAP baseline scan on the preview deployment shows no high findings.
- [ ] No secrets in the repo (secret scan).
