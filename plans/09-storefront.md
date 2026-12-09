# 09 — Storefront (customer website)

## Context

When someone opens a store's domain, they see **that store's catalog** in that store's theme, logo and fonts. You asked for just a few pages:

- **Home**
- **Company details**
- **Order history**

They come with the pages buying needs: product, cart, checkout, login and the bill link. The pages are **mobile-first** and fast, because most buyers will open the link from WhatsApp on a phone.

Routes live in `app/s/[site]/…` and are reached only through the `proxy.ts` rewrite ([02-architecture.md](02-architecture.md#request-flow-proxyts)).

---

## Pages

| Path (on the store's domain) | Page | Login needed |
|---|---|---|
| `/` | **Home** | No |
| `/c/{category}` | Category list | No |
| `/p/{product}` | Product page | No |
| `/search?q=` | Search results | No |
| `/company` | **Company details** | No |
| `/cart` | Cart | No |
| `/checkout` | Checkout (OTP step inside) | Login happens here |
| `/login` | OTP login (mobile or email) | — |
| `/orders` | **Order history** | Yes |
| `/orders/{id}` | Order detail + **Download bill** | Yes |
| `/account` | Profile + saved addresses | Yes |
| `/bill/{token}` | Public bill link (from WhatsApp) | No (secret token) |
| `/privacy`, `/terms` | Template pages with the admin's company name | No |
| `/sitemap.xml`, `/robots.txt` | Per store | — |
| (paused store) | "This store is temporarily closed" + contact button | — |

---

## Home

```
┌───────────────────────────────────────────────┐
│ [LOGO] Store name          🔍   👤   🛒(3)     │  sticky header
├───────────────────────────────────────────────┤
│  Banner / tagline (from Store profile)         │
│  [ Shop now ]                                  │
├───────────────────────────────────────────────┤
│  Categories  (chips, scroll sideways)          │
├───────────────────────────────────────────────┤
│  Products grid  (2 per row on phone, 4 desktop)│
│  ┌─────┐ ┌─────┐                               │
│  │photo│ │photo│  title · ₹450–₹490 · ● ● ●    │
│  └─────┘ └─────┘                               │
│  [ Load more ]                                 │
├───────────────────────────────────────────────┤
│  Footer: company name, address, GSTIN, phone,  │
│  email · Company details · Privacy · Terms     │
└───────────────────────────────────────────────┘
          (💬 WhatsApp button, bottom right)
```

- **Sort:** newest / price low→high / price high→low.
- **Filters:** category, price range, color, in stock only.
- The grid shows only **active** products, at most the plan's product limit ([06](06-subscription-plans-and-limits.md#safety-net-on-the-storefront)).

## Product page

- **Gallery:**
  - Swipe on phones, thumbnails on desktop, pinch/zoom.
  - It shows **the photos of the chosen color**.
- **Title, SKU, price:** a range until a size is picked, then the exact price, plus "+ GST" or "incl. GST" from the store setting.
- **Color swatches** (with names) → switch the gallery and the sizes.
- **Size chips:** the sizes of that color. Out-of-stock sizes are greyed out with a line through them.
- **Quantity:** a stepper that respects the minimum order qty.
- **Add to cart** + **Buy now**.
  - On phones a **sticky bottom bar** shows price + Add to cart.
- **Description**, then "Product details" (HSN, unit, GST %).
- **"Ask on WhatsApp"** link: opens WhatsApp to the store number with the product link filled in.

## Company details page

Everything about the admin's company, from `admin_profiles` + Store profile:

- Company name, logo, about text.
- Address 1, Address 2, City, State, Pincode, with a "Open in Google Maps" link.
- GSTIN, phone (tap to call), email (tap to mail), WhatsApp.
- Bank / UPI details are **not** shown here (only on bills), to reduce fraud risk.

---

## Cart

- **Before login:** kept in the browser (`localStorage`, key `cart:{storeId}`). It holds only node IDs + quantities, **never prices**.
- **After OTP login:** the browser cart is **merged** into the server cart (`carts`, `cart_items`). If an item is in both, the larger quantity wins.
- The cart page asks the server for **fresh prices and stock** and shows changes ("Price of Red / XL changed from ₹480 to ₹490").
- Each line: photo, title, Color / Size, price, qty stepper, remove. Then the subtotal and estimated GST.

---

## Login (OTP only, no signup)

1. **Enter mobile or email** → Turnstile check (invisible in most cases) → **Send code**.
2. **Code delivery:**
   - Mobile: WhatsApp first, SMS if fallback is on.
   - Email: by email.
3. **Enter the 6-digit code.** It reuses the reference `OtpDigitsInput`: auto-advance, paste, auto-fill from SMS on phones (`autocomplete="one-time-code"`).
4. **Account:**
   - If no customer with that mobile/email exists **in this store**, one is made now (`source = 'checkout'`).
   - Blocked customers see "Please contact the store".
5. A session cookie is set **on this store's domain only** (`__Host-cs`, 90 days).

Limits and safety: [04-security.md](04-security.md#3-otp-rules).

---

## Checkout (one page, 4 steps)

```
① Verify   ② Business details   ③ Address   ④ Review & place order
```

### ① Verify

If not logged in, the OTP box appears **inline** (same as Login). After verification, the page moves on by itself.

### ② Business details

Filled in from the last order, if any:

- **Company name** *
- Contact person *
- **GSTIN** (optional):
  - Format + checksum check.
  - The state is filled in from the first 2 digits.
  - It shows "Leave empty if you don't have GST".
- Mobile * (verified one, locked) / Email (optional, or the reverse if they logged in by email)

### ③ Address

- **Billing address:** Address 1 *, Address 2, City *, State * (list with GST state codes), Pincode * (6 digits).
- **Shipping address:** "Same as billing" ✔ or a new one.
- **Save for next time** ✔ (default on).
- **Place of supply:** the shipping state. It decides CGST+SGST (same state as the seller) or IGST (another state).

### ④ Review & place order

- **Items** with the **server-calculated** price, taxable value, GST split and total.
- **Totals:** subtotal, CGST/SGST or IGST, round-off, **Grand total**.
- Order note (optional).
- **Payment** text: "No online payment. The seller will contact you for payment." The admin can edit this text in Bill settings.
- **[ Place order ]**:
  - The button is disabled while sending.
  - The page sends a unique **idempotency key**, so a double tap = one order.

### After placing

The success page shows:

- ✔ **Order ABC/26-27/00042 placed**
- [ **Download bill (PDF)** ]
- [ **Share on WhatsApp** ]: opens `https://wa.me/?text=…` with the order number and the bill link `/bill/{token}`
- [ View my orders ]
- "We have sent your bill to {Store name} on WhatsApp."

Behind the scenes ([10-bills-and-whatsapp.md](10-bills-and-whatsapp.md)): the bill PDF is made, then sent to the **verified seller managers** (and the admin) on WhatsApp.

### Things that can go wrong (and the friendly message)

| Case | Message |
|---|---|
| Stock ran out during checkout | "Blue / L now has only 2 left. We updated your cart." |
| Price changed | "Some prices changed. Please check the total again." |
| Store paused meanwhile | "This store is not taking orders right now." |
| Too many orders (rate limit) | "Please wait a few minutes before placing another order." |
| Network error after pressing Place order | Retry with the **same** idempotency key: no duplicate order |

---

## Order history

- **List:** order no. / bill no., date, items count, total, status (Placed, Confirmed, Packed, Dispatched, Delivered, Cancelled), payment status, and **Download bill**.
- **Order detail:**
  - Items with Color / Size, quantities, prices and the totals.
  - Addresses and a status timeline.
  - [ **Download bill** ] [ **Share on WhatsApp** ] [ **Order again** ]: adds the same items to the cart with today's prices.
- **Bills are made again from the saved order snapshot**, so they always match the original even if prices changed later.

## Account

- Name, company, GSTIN.
- Saved addresses (add, edit, delete, set default).
- Mobile/email: shown, and changing them needs an OTP on the new value.
- "Log out" and "Log out of all devices".

---

## Speed and SEO

- **Speed:**
  - Store pages are **cached per store** (`'use cache'` + tags, [02-architecture.md](02-architecture.md#caching)), and cart/login parts load separately.
  - Images come in WebP at 400/1000/2000 px with `srcset`, are lazy-loaded, and use blur placeholders.
  - Only the chosen font loads, served from our own site (next/font).
  - **Speed budget** (checked by Lighthouse in CI): LCP < 2.5 s on mid-range 4G phones, CLS < 0.1, JavaScript on the home page < 150 KB gzipped.
- **SEO:**
  - Per-store `<title>`, description and Open Graph image (product photo + price).
  - JSON-LD `Product` and `Organization`.
  - `sitemap.xml` and `robots.txt` per store.
  - Canonical URL = the store's **primary** domain.
  - Draft, archived and over-limit products are `noindex` / not listed.
- **Accessibility:** tap targets ≥ 44 px, labels on every input, focus rings, color contrast checked, works with zoom up to 200 %.
