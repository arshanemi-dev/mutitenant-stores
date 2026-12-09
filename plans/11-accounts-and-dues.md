# 11 — Accounts and Dues

## Context

There is no online payment on the store. Buyers pay the seller by cash, UPI, bank transfer or cheque, often later and often in parts. The admin needs to know, at any time:

- **Who has paid** and who hasn't.
- **How much money is still to come**, per customer and in total.
- **Which bills** are paid, partly paid or unpaid.

The Accounts panel is a simple **customer ledger** (khata) built so that **numbers can't be changed quietly**.

---

## 1. Ledger rules

- **One running ledger per customer** (`ledger_entries`).
- **Plus (+) = customer owes more · Minus (−) = customer paid or got credit.**

| Event | Entry | Amount |
|---|---|---|
| Order placed (bill) | `invoice` | + bill total |
| Payment received | `payment` | − amount |
| Order cancelled / returned | `credit_note` | − bill total (or the returned part) |
| Opening balance (old dues when a customer is added) | `opening_balance` | + or − |
| A mistake is fixed | `reversal` | the exact opposite of the wrong entry |

- **Balance due** = sum of all entries for that customer.
- **Nothing is ever edited or deleted.** A database trigger blocks UPDATE and DELETE on `ledger_entries`.
  - A wrong payment is fixed by **Void payment** (reason required). This writes a `reversal` entry and keeps both lines visible.
  - This is how real account books work, and it stops anyone quietly changing a past number.
- Every money action is written to `audit_log` (who, when, before, after).

---

## 2. Recording a payment

**Record payment** form (from Accounts, the customer page or the order page):

| Field | Notes |
|---|---|
| Customer * | Pre-filled when opened from a customer or order |
| Amount * | ₹, > 0 |
| Date received * | Default today, can't be in the future |
| Mode * | Cash · UPI · Bank transfer · Cheque · Other |
| Reference | UPI ref / UTR / cheque no. (the same reference twice for one customer → warning) |
| Note | Optional |
| Apply to | **Oldest bills first** (default) or **Choose bills** (pick bills and the amount for each) |

On save, `record_payment()` runs in **one transaction**:

1. Insert the `payments` row and the `ledger_entries` (−amount).
2. Allocate to bills (`payment_allocations`): oldest unpaid first, or as chosen.
3. Update each touched order's `payment_status`:
   - `paid` when the allocated total ≥ bill total.
   - `partly_paid` when it is > 0.
   - `unpaid` otherwise.
4. If the payment is **more than all open bills**, the extra stays as **advance** (a negative balance). It is used up by the next bills automatically.

**Shortcut: "Mark as paid"** on an order or bill opens the same form with the amount = what's left on that bill and Apply to = that bill.

**Void payment:**

- It needs a reason.
- It writes a reversal, removes the allocations and recalculates the order statuses.
- The voided payment stays visible with a line through it.

---

## 3. Screens

### Accounts overview

```
┌──────────────┬──────────────┬──────────────┬──────────────┐
│ To collect   │ Collected    │ Overdue      │ Advance held │
│ ₹ 4,82,300   │ this month   │ > 30 days    │ ₹ 12,000     │
│ 38 customers │ ₹ 1,20,450   │ ₹ 2,10,000   │              │
└──────────────┴──────────────┴──────────────┴──────────────┘
Ageing:  0–30 days ₹2,72,300 · 31–60 ₹1,10,000 · 61–90 ₹60,000 · 90+ ₹40,000
```

- **Customer dues list:** customer / company, mobile, total billed, total paid, **balance due**, oldest unpaid bill date, ageing bucket, last payment date.
  - Filters: has dues, overdue > 30/60/90 days, has advance.
  - Sort by due (biggest first).
- **Row actions:**
  - Record payment.
  - View ledger.
  - Send statement.
  - **Send reminder** (WhatsApp share link with the amount due + statement link).

### Customer ledger (statement view)

| Date | Entry | Bill / Ref | Debit (+) | Credit (−) | Balance |
|---|---|---|---|---|---|
| 01-11-2026 | Opening balance | — | 5,000 | | 5,000 |
| 03-11-2026 | Bill | ABC/26-27/00031 | 12,450 | | 17,450 |
| 10-11-2026 | Payment (UPI, ref 4419…) | | | 10,000 | 7,450 |
| 12-11-2026 | Credit note (return) | ABC/26-27/00031 | | 1,200 | 6,250 |

- Date range filter.
- **Download statement PDF** and **Share on WhatsApp** (same engine as bills, [10](10-bills-and-whatsapp.md#customer-statement-pdf)).
- **Export Excel.**

### Payments list

- Every payment with date, customer, amount, mode, reference, the bills it was applied to, recorded by, and status (recorded / void).
- Filters: date, mode, customer.
- Total for the filter.

### On other screens

- **Orders list / detail:** a payment status badge (Unpaid / Partly paid / Paid) and "₹X left".
- **Customer page:** a balance due badge plus the ledger tab.
- **Dashboard:** a "Money to collect" card.
- **Storefront order history:** the customer sees each order's payment status (not the full ledger in version 1).

---

## 4. Rules and checks

- The amount must be > 0 and in whole paise. The date can't be in the future.
- A payment allocated to bills can't be more than those bills' open amounts. Anything extra becomes advance.
- **Who can:** only the store's `admin` in version 1. A limited "accountant" role comes later.
- **Rate limit** on payment actions (per admin) and step-up OTP for **void** if the amount is more than ₹50,000 (the admin can change this).
- **Rounding:** all maths in paise. The balance is shown with ₹ and Indian commas (`₹4,82,300.00`).

---

## 5. Data (from [03-database.md](03-database.md#accounts-ledger))

`ledger_entries`, `payments`, `payment_allocations`, plus `orders.payment_status`. The DB functions are `record_payment()`, `void_payment()`, and `change_order_status()` (credit note on cancel/return).

A **customer balance view** is made in SQL:

```sql
CREATE VIEW customer_balances AS
SELECT store_id, customer_id,
       SUM(amount_paise)                                   AS balance_paise,
       SUM(amount_paise) FILTER (WHERE kind = 'invoice')   AS billed_paise,
       -SUM(amount_paise) FILTER (WHERE kind = 'payment')  AS paid_paise
FROM ledger_entries GROUP BY store_id, customer_id;
```

The overview numbers and ageing are worked out on the server for the store, with `store_id` always in the filter.

---

## 6. Platform side (master admin)

The master's own money (plan fees from admins) uses the **same rules** (append-only, allocation, void with reason) in separate platform tables. See [06-subscription-plans-and-limits.md](06-subscription-plans-and-limits.md#platform-bills-and-payments).

---

## 7. Tests

- **Unit:** oldest-first allocation, partial payments, over-payment → advance, ageing buckets on edge dates.
- **Integration:**
  - `record_payment` then `void_payment` → the balance is back to the start and the statuses are right.
  - A cancelled order → credit note → the balance is reduced.
  - UPDATE/DELETE on `ledger_entries` fails.
  - Two payments recorded at the same moment for one customer → both allocated correctly (row locks).
- **Isolation:** admin of store A can't see or record payments for store B customers (404).
- **E2E:** order placed → "Unpaid" → record a part payment → "Partly paid ₹X left" → record the rest → "Paid" → the statement PDF shows the right running balance.
