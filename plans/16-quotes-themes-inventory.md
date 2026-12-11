# 16 — Store themes, quotation orders, invoices and inventory

Added 2026-12-11 from the owner's request. This changes how a buyer orders: there is no instant
checkout any more. A cart becomes an **open order (quotation)** that buyer and seller both edit,
then the buyer confirms and the seller makes the bill.

## 1. Two store themes

| | Theme 1 — Classic | Theme 2 — Quick order |
|---|---|---|
| Catalog | Grid of product cards | One long page, every product fully shown |
| Product page | Yes (`/p/{slug}`) | **No separate page** |
| Each product shows | Photo, price, colours | Photos (swipe) → colours → sizes with prices → title → description (first 20 words, **More details** opens the rest) → **Add to cart** |
| After Add to cart | Toast | The button becomes **− qty +** |
| Buy now | Yes | **No** |

- Stored in the store theme JSON as `layout: 'classic' | 'quick'` (default classic).
- **Both the master admin and the store owner can change it.** The master admin can also open a
  store's settings (store details, theme & fonts, bills) from the master panel and change them.

## 2. The order flow (both themes)

```
Buyer: add to cart ──► Cart: only a SHARE button
        │ not logged in → mobile number → WhatsApp code → account made + logged in (never asked again)
        ▼
OPEN ORDER (status "pending", number ORD-00012) — one per buyer per store
        │  • more "Add to cart" from the catalog goes INTO this open order
        │  • buyer: change quantity / remove (not prices), share the link again and again (quotation)
        │  • seller (admin panel): change quantity, price, % discount per product, add/remove products,
        │    discount for the whole order (% or ₹ — spread over every product's selling price), note,
        │    save → share with the buyer on WhatsApp
        │  • the seller is told on WhatsApp when an open order starts, changes or is confirmed
        ▼  buyer taps CONFIRM → details (company, GSTIN, address) asked only if missing
ORDER PLACED (status "placed") — stock goes down, "the seller will contact you and share your bill"
        ▼  seller (admin panel) — an INVOICE NUMBER box, filled with the next number (last + 1);
        │  the seller may change it → "Save invoice & make bill"
INVOICED — bill PDF (no payment QR, no bank account — details only), share on WhatsApp / download.
        │  The invoice number box stays: the seller can still correct the number.
        ▼  confirmed → packed → dispatched → delivered (as before)
```

Rules:
- Both sides save with a **version number**. If the other side changed the order meanwhile, the save is
  refused with "reload to see the latest" — nobody confirms a price they have not seen.
- The share link `/q/{orderId}.{signature}` opens a read-only quotation with photos, prices and totals.
  The logged-in buyer gets their editable page; a "Seller? Manage this order" link opens the admin panel.
- A placed order without an invoice can be **reopened** by the seller (back to open, stock returned).
- Money owed (accounts, dues) counts only **invoiced** orders. Sales numbers count placed orders.
- GST is worked out on each line after its discounts (the order discount is split into the lines first).

## 3. Inventory (admin panel → Inventory)

- Every sellable item (product + colour/size, and simple products) with stock, low-stock level,
  status (in stock / low / out), stock value, and how many are sitting in open orders.
- Filters (all / low / out of stock), search by title or SKU, pages of 50.
- **Adjust stock**: add (stock received), remove (damaged / lost), or set an exact count (count
  correction), always with a reason and an optional note. Every change is logged with who and when.
- Stock history for each item, and a CSV download of the full stock list.
- Simple products (no colours/sizes) can now have stock too.

## 4. Not changed

Plans and product limits, storage (own / Cloudflare R2), login and security rules, accounts and
payments (now on invoiced orders), the master admin panel.
