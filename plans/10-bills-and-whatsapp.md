# 10 — Bills (PDF) and WhatsApp

## Context

Every order makes a **bill PDF** with the admin's company name and GSTIN. The bill goes **automatically on WhatsApp** to the admin's **verified seller managers**. The customer can download it at any time from Order history and share it on WhatsApp.

We reuse the reference app's bill ideas: `lib/invoicePdf.js` (`amountInWords`, CGST/SGST vs IGST split) and `lib/billing.js` (`GSTIN_REGEX`, `normalizeBilling`). But we build the PDF **on the server**, while the reference builds it only in the browser.

---

## Placing the order safely

The maths lives in **one place** (`lib/shared/gst.ts`, TypeScript). The database guarantees that nothing changed between "review" and "place".

1. The server reads the cart, the products (with `updated_at` as a **version**), the stock and the store settings.
2. The server works out every line with `gst.ts` (below).
3. It calls `place_order(...)` with the lines, the product versions and the **idempotency key**. Inside **one transaction**:
   1. If an order with this idempotency key exists → **return it** (double tap = one order).
   2. Lock the sellable items (`FOR UPDATE`, sorted by ID so two orders can't deadlock).
   3. If any product's `updated_at` changed → `PRICE_CHANGED` (the checkout shows the new prices).
   4. If any stock is too low (and backorders are off) → `OUT_OF_STOCK` with the item and how many are left.
   5. Take stock off and write `inventory_movements`.
   6. Lock `invoice_counters (store_id, fy)` → `last_seq + 1` → **bill number**.
   7. Insert `orders` (with the **seller and buyer snapshot**), `order_items`, `order_events`, `invoices`, and the **ledger debit**.
4. Commit. If anything fails, everything rolls back, **including the bill number**, so there are no gaps.
5. Right after the response, `after()`:
   - Queues the WhatsApp messages in `notification_outbox` and tries to send them at once.
   - Updates `store_daily_stats`.

**The order number is the bill number** (one number for both, simpler for everyone).

---

## Bill number

- **Format:** `{PREFIX}/{FY}/{seq}`, for example `ABC/26-27/00042`.
- **PREFIX:** 1–4 letters from Bill settings (default = first letters of the store name).
- **FY:** Indian financial year, April → March (`26-27`).
- **seq:** 5 digits, starting at 00001 each financial year, per store.
- It is **at most 16 characters**, as the GST rules ask. The settings form blocks prefixes that would go over.
- **No gaps and no repeats:** the counter row is locked inside the same transaction as the order.

## GST maths (`lib/shared/gst.ts`)

All amounts are **whole paise**.

| Store setting "Prices are" | Taxable value of a line | Tax of a line |
|---|---|---|
| **+ GST** (default, wholesale) | `unit_price × qty` | `round(taxable × rate / 100)` |
| **including GST** | `round(unit_price × qty × 100 / (100 + rate))` | `unit_price × qty − taxable` |

- **Same state** (seller `state_code` = place of supply): `CGST = floor(tax / 2)`, `SGST = tax − CGST`, so the paise always add up.
- **Other state:** `IGST = tax`.
- **Place of supply** = the state of the **shipping** address.
- **Round-off** (setting on): grand total rounded to the nearest rupee, with the difference shown as "Round off".
- **Seller without a GSTIN:** no GST is added, and the title can't be "Tax Invoice" (it becomes "Bill" / "Estimate").
- **Amount in words:** reuse `amountInWords` from the reference (Indian lakh/crore wording).
- **Unit tests:**
  - Same state / other state.
  - Inclusive / exclusive.
  - Odd-paise tax split.
  - 0 % and 28 % rates.
  - Round-off up and down.
  - Many lines with different rates.
  - Totals always = sum of lines.

---

## PDF layout (A4)

```
┌──────────────────────────────────────────────────────────────────────┐
│ [LOGO]  ABC TEXTILES PVT LTD                     TAX INVOICE         │
│         Address 1, Address 2                     Bill no: ABC/26-27/00042
│         City, State – Pincode                    Date: 08-12-2026    │
│         GSTIN 24ABCDE1234F1Z5 · +91 98… · mail@… Place of supply:    │
│                                                  Gujarat (24)        │
├───────────────────────────────┬──────────────────────────────────────┤
│ Bill to                       │ Ship to                               │
│ XYZ Traders (Ravi Kumar)      │ XYZ Traders                           │
│ GSTIN 27…                     │ Address 1, Address 2, City, State, PIN│
│ Address…  +91 9…              │                                       │
├──┬──────────────────────┬──────┬──────┬────┬──────┬────────┬─────┬────────┬────────┤
│# │ Item (Color / Size)  │ SKU  │ HSN  │Qty │ Rate │Taxable │GST% │CGST/SGST│ Amount│
│  │                      │      │      │    │      │        │     │ or IGST │       │
├──┴──────────────────────┴──────┴──────┴────┴──────┴────────┴─────┴────────┴────────┤
│ Tax summary by rate / HSN                                                          │
│                                    Subtotal ₹ …  CGST ₹ …  SGST ₹ …  Round off ₹ … │
│                                                          GRAND TOTAL  ₹ 12,450.00   │
│ Amount in words: Twelve thousand four hundred fifty rupees only                    │
├────────────────────────────────────┬───────────────────────────────────────────────┤
│ Bank: name · A/c · IFSC · Branch   │  [UPI QR]  Pay ₹12,450 to abc@okbank          │
│ Terms & conditions …               │  For ABC TEXTILES PVT LTD  [signature/stamp]  │
├────────────────────────────────────┴───────────────────────────────────────────────┤
│ This is a computer-generated bill.                              Page 1 of 1        │
└────────────────────────────────────────────────────────────────────────────────────┘
```

- **Tools:** jsPDF + jspdf-autotable, run **on the server** (`lib/server/bills/pdf.ts`).
- **Font:** **Noto Sans** is embedded so `₹` prints. The reference uses "Rs." because the built-in fonts have no ₹ sign.
- **UPI QR:** made from `upi://pay?pa={upi}&pn={company}&am={total}&tn={bill no}`. It is shown only if a UPI ID is set.
- **"CANCELLED" stamp:** printed across the page when the order is cancelled. The bill is never deleted.
- **Long orders** flow onto more pages, with the table header repeated.
- **No PDFs are stored:** they are built **fresh from the saved order snapshot** every time. So:
  - Bills don't use the store's storage quota.
  - An old bill always shows the old prices and the old company details.
  - Building one takes about 100 ms.

### Where bills can be opened

| Who | Path | Check |
|---|---|---|
| Customer | `/orders/{id}/bill.pdf` (store domain) | Customer session + `order.customer_id` |
| Admin | `/api/admin/{store}/orders/{id}/bill.pdf` | `requireStoreAdmin` |
| WhatsApp / share link | `/bill/{token}` (store domain) | Secret token: 32 random bytes, only its hash is stored. Rate-limited, `noindex`, `no-referrer`. The admin can **cancel and remake** the link. |

---

## WhatsApp: sending the bill automatically

### Who gets it

- Every **verified + active** seller manager of the store.
- The admin's own mobile, if "Send bills to me too" is on.
- **The customer**, if the store setting "Send bill to customer on WhatsApp" is on (default on). This uses the mobile they verified at checkout.

### How

- **Sender:** the platform's WhatsApp Business number through **MSG91** (one number for all stores, and every message names the store).
  - Later option: an admin connects their own WhatsApp Business number.
- **Two Meta-approved "utility" templates** (made once by the master):

  | Template | Header | Body (example) |
  |---|---|---|
  | `new_order_bill` (to managers) | **Document**: the bill PDF link (`/bill/{token}`), file name `ABC-26-27-00042.pdf` | "New order {{1}} for {{2}} from {{3}}. Total ₹{{4}}. {{5}} items." |
  | `order_bill_customer` (to customer) | **Document**: same PDF | "Thank you for your order {{1}} with {{2}}. Your bill is attached." |

- **New code:** `lib/server/notify/whatsapp.ts` → `sendWhatsappDocument({ to, template, documentUrl, fileName, bodyVars })`.
  - The reference `lib/whatsapp.js` only sends **OTP** templates, so this is a **new** function.
  - **Check the exact MSG91 payload for document headers in the MSG91 docs during Phase 3.** It is not tested yet.
- **Message outbox:**
  - **One row per recipient**, with the idempotency key `bill:{orderId}:{recipientHash}`, so a person never gets the same bill twice.
  - The first send happens straight after the order.
  - **Retries** after 1, 5, 15 and 60 minutes, then `dead`. The order shows "⚠ WhatsApp not sent" with a **Resend** button for the admin.
- **Delivery status:** the MSG91 webhook `/api/webhooks/msg91` (checked with a shared secret) updates the status to sent / delivered / read / failed. The order page shows ✔ / ✔✔.
- **Costs:** each WhatsApp message has a small fee. The master sees the counts per store in the outbox, and they can later be billed as an add-on.

### "Share on WhatsApp" button (free, by hand)

- **Customer:** on the success page and in order detail. It opens `https://wa.me/?text=` with "Order {no} from {store}: {bill link}", and the customer picks the chat.
- **Admin:** on the order page, "Send to customer". It opens `https://wa.me/{customerMobile}?text=…`.
- These links can carry only **text with the bill link**, not the PDF file itself. That's why the automatic send exists.

---

## Verifying numbers before they get bills

**Seller managers:**

1. The admin adds the name + number (step-up OTP for the admin).
2. A WhatsApp OTP goes to the manager (purpose `verify_manager`, 10 minutes, 5 tries).
3. The admin types the code the manager received → `verified_at` and `consent_at` are saved.

**Rules:**

- Only `verified_at IS NOT NULL AND is_active` numbers get bills.
- A changed number must be verified again.

**The admin's own mobile and email** are verified at invite time ([05-master-admin-panel.md](05-master-admin-panel.md#create--edit-admin-form)). A changed mobile/email needs an OTP on the new value.

---

## Customer statement PDF

The same engine makes the **customer statement** used in Accounts ([11-accounts-and-dues.md](11-accounts-and-dues.md)):

- A date range.
- The opening balance.
- Every bill / payment / credit note with a running balance.
- The closing balance due.

It is shared the same way, by a token link or the WhatsApp button.

---

## Tests

- **Unit:** `gst.ts` (all cases above), bill number format and the 16-character limit, FY change on 1 April, `amountInWords`.
- **Integration:**
  - 50 orders placed at the same time → 50 different numbers with no gaps.
  - A failed order doesn't use a number.
  - The same idempotency key → one order.
  - `PRICE_CHANGED` and `OUT_OF_STOCK` paths.
- **PDF:** build a bill, read it back with a PDF text reader, and check it holds the company name, GSTIN, bill no., ₹ total and tax split.
- **Outbox:**
  - Fake MSG91 failure → retries → `dead` → resend works.
  - The same order never sends twice to one number.
- **E2E:** checkout → success page → download the bill → outbox rows exist for every verified manager, and none for unverified ones.
