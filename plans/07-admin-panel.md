# 07 — Admin Panel (store owner)

## Context

The admin (seller) runs their store from `app.yourplatform.com/admin/{store}`. If they own more than one store, a **store switcher** sits in the top bar.

Every page checks two things on the server: the user is an `admin`, and they **own this store**.

---

## Menu (sidebar groups)

| Group | Pages |
|---|---|
| **Overview** | Dashboard |
| **Sell** | Orders · Customers · Accounts |
| **Catalog** | Products · Categories · Inventory |
| **Reports** | Sales |
| **Store** | My plan · Settings (Store profile · Company details · Theme & fonts · Bill settings · Seller managers · Storage) |

- The menu is built from one `NAV_CONFIG`, the same idea as the reference `lib/permissions.js`.
- On phones it becomes a slide-in drawer (the reference `AdminShell`/`Sidebar` behaviour).

---

## First-time setup checklist (on the dashboard until done)

1. ✔ Verify mobile and email (done at the invite).
2. ☐ Add store logo and name.
3. ☐ Check company details (shown on bills).
4. ☐ Add bank / UPI details for bills.
5. ☐ Add and verify at least one **seller manager** WhatsApp number.
6. ☐ Add your first product.
7. ☐ Share your store link (copy button + WhatsApp share).

---

## Dashboard

- **Cards:** Sales today · This month · Orders to confirm · **Money to collect** (total dues) · Low-stock items · Products "X of Y" (plan).
- **Chart:** sales per day for the last 30 days (chart.js).
- **Lists:** latest 10 orders, top 5 products this month, top 5 customers by dues.
- **Plan banner:** shown when ≤ 7 days are left, when the store is in grace, or when it is paused.

---

## Orders

### List

| Column | Notes |
|---|---|
| Order no. / Bill no. | Search by order no., bill no., customer, mobile, GSTIN |
| Date | Date range filter |
| Customer (company) | Link to the customer page |
| Items / Total | |
| Status | placed → confirmed → packed → dispatched → delivered · cancelled · returned |
| Payment | Unpaid / Partly paid / Paid (from Accounts) |
| WhatsApp | ✔ sent / ⚠ failed (resend button) |

- **Bulk actions:** change status, download bills (ZIP), export Excel.
- **Paging and search run on the server** (the reference DataTable only works in the browser and won't scale).
- **Saved filters:** "To confirm", "To dispatch", "Unpaid".

### Order detail

- **Header:** order no., bill no., status, and buttons: **Download bill** · **Resend on WhatsApp** · **Record payment** · **Change status**.
- **Body:**
  - Items with variant (Color / Size), SKU, HSN, qty, rate, tax and amount.
  - The totals block.
  - Customer and addresses (the snapshot at order time).
  - Status timeline (`order_events`) with notes.
  - Internal note (not shown to the customer).
- **Cancel / Return** (reason required):
  - Stock goes back.
  - A **credit note** goes into the ledger.
  - The bill stays, marked "Cancelled". GST rule: a bill is never deleted.

### Allowed status moves

```
placed → confirmed → packed → dispatched → delivered
placed / confirmed / packed → cancelled
dispatched / delivered → returned
```

Any other move is refused by `change_order_status()`.

---

## Customers

- **List:** name, company, mobile, email, GSTIN, orders, **balance due**, status, source (checkout / added by admin).
- **Add customer** (admin creates customers):
  - Fields: name, company, GSTIN (checked), mobile and/or email (at least one), billing address (address 1, address 2, city, state, pincode), shipping address, opening balance (optional → ledger entry).
  - The customer can then log in on the store with that mobile/email using OTP.
- **Customer page (tabs):**
  - Profile.
  - Addresses.
  - Orders.
  - **Ledger** (from [11-accounts-and-dues.md](11-accounts-and-dues.md)).
  - Notes.
  - Actions: Block / unblock, **Export data / Delete data** (privacy request).
- **Blocked customers** can't log in or order.
- **Duplicates:** the mobile and email are unique per store. When a new mobile matches an old one, the screen offers "open existing customer".

---

## Products, Categories, Inventory

The full catalog design is in **[08-product-catalog.md](08-product-catalog.md)**.

- **Products:**
  - The list has a thumbnail, SKU, title, variants count, price range, total stock, status, and the **plan counter** "X of Y".
  - Bulk: activate, archive, change category, export.
- **Categories:** a simple tree (2 levels) with drag-drop order.
- **Inventory:**
  - Every sellable SKU (product + color + size) with stock, and inline stock edit (writes `inventory_movements`).
  - Low-stock threshold per product.
  - **Excel export → edit → import** for bulk stock updates. A preview shows the changes before saving.
  - A movement history per SKU.

---

## Sales (reports)

- **Filters:** date range (today, 7 days, this month, last month, this FY, custom).
- **Numbers:** total sales, orders, average order value, tax collected (CGST / SGST / IGST), cancelled/returned value.
- **Breakdowns:** by day/week/month, by product, by category, by customer, by state.
- **GST summary:** taxable value and tax by rate and by state, for the accountant.
- Every report can be **exported to Excel** (exceljs).

---

## Accounts

See **[11-accounts-and-dues.md](11-accounts-and-dues.md)**. Summary:

- Total to collect.
- Collected this month.
- Overdue by age.
- The customer list with dues.
- **Record payment** and **Mark paid** actions.
- Customer statement PDF, shareable on WhatsApp.

---

## My plan

See [06-subscription-plans-and-limits.md](06-subscription-plans-and-limits.md#3-what-the-admin-sees):

- Plan, days left and usage (products, storage).
- History and platform bills.
- **Request renewal / change**.

---

## Settings

All settings pages follow one pattern (improved from the reference):

- **Loading:** a skeleton while loading, and an error box with **Retry** if loading fails.
- **Editing:**
  - One form.
  - A **sticky save bar** that shows only when something changed.
  - A warning when leaving with unsaved changes.
- **Saving:**
  - Sends a **PATCH** with only the changed fields. This uses the reference `applyPreferencesPatch` rules: sent keys replace, `null` deletes, missing keys are kept.
  - The server checks with zod.
  - A toast confirms.
  - `revalidateTag('store:{id}:settings', 'max')` so the storefront updates.

### Store profile

- Store display name, short tagline, about text (cleaned HTML).
- **Logo** (light + dark versions), **favicon**.
- Store contact WhatsApp number (the floating button on the storefront) and email.
- Social links.

### Company details (read-only for the admin)

- Company name, GSTIN, address 1, address 2, city, state, pincode, phone, email.
- These are controlled by the master admin, because they print on bills.
- A **"Request a change"** button sends the new values to the master for approval.

### Theme & fonts

- **Theme preset:** 6–8 ready themes (Clean, Bold, Elegant, Fresh, Dark, Wholesale …).
- **Brand colors:** primary + accent.
  - Text colors adjust by themselves to keep **4.5 : 1 contrast**, using the reference `lib/themeContrast.js` `withReadableText()` idea.
  - Background, card and border colors come from the preset, with an "Advanced" toggle.
- **Font family:** a list of about 10 fonts:
  - Inter, Poppins, Plus Jakarta Sans, DM Sans, Nunito, Outfit, Manrope, Roboto, Open Sans, Noto Sans (good for Indian names).
  - Each choice shows a live sample.
- **Font size:** **A− / A+** buttons and a slider, scale **0.875 → 1.25** in steps of 0.0625, with the % shown. It changes `html { font-size }`, the same idea as the reference `--si-font-scale`.
- **Corner style:** sharp / soft / round. **Mode:** light / dark.
- **Live preview:** the right side shows the storefront home and a product card **in a frame**, updated as you change things.
- **Reset to preset** button.
- Storage format: `store_settings.theme` (JSON, checked) → CSS variables in the store layout, so the first paint already uses the right theme (no flash).

### Bill settings

- **Bill title:** "Tax Invoice" (default if a GSTIN exists) / "Proforma Invoice" / "Estimate".
- **Bill number prefix** (up to 4 letters), for example `ABC` → `ABC/26-27/00001`.
- **Prices are:** "+ GST" (default for wholesale) or "including GST".
- Round the total to the nearest rupee (on/off).
- Bank details (account name, number, IFSC, branch) and **UPI ID** (a UPI QR code is printed on the bill).
- Terms & conditions text, signature/stamp image.
- Changing bank or UPI details needs a **step-up OTP**, and the change is logged. This guards against someone changing where buyers send money.

### Seller managers

| Name | WhatsApp number | Status | Last bill sent | |
|---|---|---|---|---|
| Ravi | +91 98xxxxxx10 | ✔ Verified | 2 h ago | Disable · Remove |
| Priya | +91 99xxxxxx44 | ⏳ Waiting for OTP | — | Resend · Remove |

**Adding a manager:**

1. **Add manager** → name + number.
2. The system sends a WhatsApp **OTP** to that number (step-up OTP for the admin first).
3. The manager tells the admin the code → the admin types it in → **Verified**. The consent time is saved.

**Who gets bills:**

- Only **verified + active** numbers get bills.
- The admin's own verified mobile can also get bills (toggle).
- Up to 10 managers per store (the master can change this).

### Storage (read-only)

- Mode (Supabase 1 GB / R2).
- A usage bar "620 MB of 1 GB".
- The biggest files.
- A tip: "Remove unused photos to free space."
- At 100 %, photo uploads are blocked with this message: "Storage full. Delete photos or ask the platform for more space."
