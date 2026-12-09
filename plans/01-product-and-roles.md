# 01 — Product and Roles

## Context

We are building a **store platform** (like Dukaan) for wholesale and B2B sellers.

- The **platform owner** (master admin) creates sellers (admins) and gives each one a store.
- Each **store** opens on its own sub-domain (`mystore.yourplatform.com`) or a custom domain (`mystore.com`).
- **Buyers** (customers) open the store, add products to the cart, check out with their business details (company, address, GST), and get a **bill PDF**.
- The bill goes **automatically on WhatsApp** to the seller's managers.
- There is **no online payment** on the store. The seller records payments in the **Accounts** panel, which shows how much money each customer still owes.

`yourplatform.com` is a placeholder until the real domain is chosen.

---

## Decisions already made

| Topic | Decision |
|---|---|
| Who creates admin accounts | Only the **master admin**. The admin gets an invite link, verifies mobile + email by OTP and sets a password. |
| Who can order | **Anyone.** Catalog and prices are public. The buyer verifies mobile or email by OTP at checkout, and the customer account is made then. The admin can also add customers by hand. |
| Payment | **No online payment** at checkout. Payments are recorded by the admin in Accounts. |
| Bill on WhatsApp | **Automatic** to verified seller-manager numbers (WhatsApp Business API through MSG91), **plus** a "Share on WhatsApp" button for the customer. |
| Subscription plans | Monthly / Quarterly / Yearly plans with **fixed prices**, fully controlled by the master admin. Every plan has a **product limit**: 30 / 50 / 100 by default. See [06-subscription-plans-and-limits.md](06-subscription-plans-and-limits.md). |
| Language | TypeScript (can be changed to JavaScript before Phase 0 starts). |
| Hosting | Vercel (same as the reference app). |

---

## The 3 roles

| Role | Who | Where they work | How they log in |
|---|---|---|---|
| `master_admin` | Platform owner (you) | `app.yourplatform.com/master` | Email or mobile + password, **plus OTP on every login** |
| `admin` | Seller / store owner (a company) | `app.yourplatform.com/admin/{store}` | Email or mobile + password. OTP on a new device and for risky actions. |
| `customer` (the "users" role) | Buyer of one store | The store's own domain | **OTP only** (mobile on WhatsApp/SMS, or email). No signup form. |

There is one more group of people with **no login**:

| Group | What they are |
|---|---|
| **Seller managers** | WhatsApp numbers added by the admin. They receive every bill. Each number must be **verified by OTP** before it gets bills. |

### Why customers are per store

- A buyer who orders from two stores has **two separate customer accounts**, one in each store.
- A store can never see another store's buyers.
- The same mobile number can exist in many stores.

---

## What each role can do (permission table)

✅ = can do · 👁 = can only view · — = no access

| Area | master_admin | admin | customer |
|---|---|---|---|
| Create / edit / pause **admins** (company, GST, address 1, address 2, mobile, email) | ✅ | — | — |
| Create **stores** for an admin | ✅ | — | — |
| Assign **domains** (sub-domain, custom domain) | ✅ | 👁 (sees DNS steps) | — |
| **Database setup** (platform DB or admin's own Supabase) | ✅ | — | — |
| **Storage mode** per admin (Supabase 1 GB free, or Cloudflare R2 paid) | ✅ | 👁 (usage bar) | — |
| **Subscription plans** (create plans, prices, product limits) | ✅ | — | — |
| Assign / renew / change a store's plan, record plan payments | ✅ | 👁 "My plan" + request renewal | — |
| See all admins, stores, domains, platform payments | ✅ | — | — |
| "View as admin" (read-only, logged) | ✅ | — | — |
| Products, variations, photos, inventory | 👁 (support view) | ✅ | 👁 (store pages) |
| Customers (create, edit, block) | 👁 | ✅ | own profile |
| Orders (status, notes, bills) | 👁 | ✅ | own orders |
| Accounts (record payments, dues) | 👁 | ✅ | — |
| Sales reports | 👁 (all stores) | ✅ (own stores) | — |
| Seller-manager WhatsApp numbers | 👁 | ✅ (must verify) | — |
| Store settings (name, logo, theme, font family, font size) | 👁 | ✅ | — |
| Company details (shown on bills) | ✅ edits | 👁 (request a change) | 👁 (company page) |
| Place order, download bill, order history | — | — | ✅ |
| Audit log | ✅ all | own store only | — |

> **Company details are controlled by the master admin**, because they print on legal bills (GSTIN, address). The admin can send a "change request". The master approves it, and the change is logged.

---

## Main journeys

### A. Master admin onboards a new seller

1. **Admins → New admin**: company name, GSTIN (checked), address 1, address 2, city, state, pincode, mobile, email.
2. The system sends an **invite** link (WhatsApp + email, valid 72 hours).
3. **Stores → New store** for that admin: store name, sub-domain (checked against a reserved list), currency INR, timezone.
4. **Choose a plan** (Monthly / Quarterly / Yearly) and record the payment, or mark it "due by {date}".
5. **Data placement**: the platform database (default, instant) or the admin's own Supabase (setup wizard).
6. **Storage mode**: Supabase 1 GB (free) or Cloudflare R2 (paid, bigger quota).
7. Optional: add a **custom domain**. The system shows the DNS records and checks them until the domain is live.
8. The store goes **live** once it has an active plan and a verified admin.

### B. Admin sets up and sells

1. Opens the invite → verifies mobile + email by OTP → sets a password.
2. **Settings**: store name, logo, theme, font family, font size, bill settings (bank details, UPI, terms).
3. **Seller managers**: adds WhatsApp numbers → each one is verified by OTP.
4. **Products**: SKU, title, description, levels (Color → Size), a price at any level, up to 5 photos per color, stock per size. A counter shows "12 of 30 products used".
5. Shares the store link.

### C. Customer buys

1. Opens `mystore.yourplatform.com` → home page → product → picks color and size → adds to cart.
2. **Checkout** → enters mobile or email → OTP → company name, contact name, GSTIN (optional), billing address (address 1, address 2, city, state, pincode), shipping address.
3. **Place order** → the bill PDF is made (with the admin's company name + GSTIN) → the success page shows **Download bill** and **Share on WhatsApp**.
4. The system sends the bill PDF on WhatsApp to every **verified** seller manager (and the admin).
5. Later: the **Order history** page lists all orders, and any bill can be downloaded again.

### D. Admin collects money

1. **Accounts** → the customer list shows a balance due for each customer.
2. **Record payment** (cash, UPI, bank, cheque) → it is matched to the oldest bills first → each order shows Paid / Partly paid / Unpaid.
3. The customer statement can be shared as a PDF on WhatsApp.

### E. Plan renewal

1. 7, 3 and 1 days before the end date: reminders go to the admin (WhatsApp + email) and appear in the master dashboard.
2. The admin presses **Request renewal** (or asks to change the plan).
3. The master renews it and records the payment → a new period starts the day after the old one ends.
4. If nobody renews: the **grace period** starts (default 7 days; no new products can be added). After that the store is **paused**. No data is deleted.

---

## Out of scope for the first version (can be added later)

- Online payment at checkout (Razorpay / UPI collect).
- Admin staff sub-users (an "accountant" or "packer" role).
- Shipping integrations (Shiprocket etc.) and e-way bills.
- Coupons and discounts on the store.
- Several languages on the storefront.
- An admin mobile app (the panels are made to work well in a phone browser).
