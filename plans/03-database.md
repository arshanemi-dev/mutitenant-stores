# 03 — Database

## Context

There are **two groups of tables**:

1. **Platform tables:** they always live in the **platform Supabase**. They hold login, sellers, stores, domains, plans, quotas, messages and logs.
2. **Store-data tables:** products, customers, orders, ledger and settings. They live in the platform DB for `shared` stores, or in the **admin's own Supabase** for `own` stores. They have the **same schema** in both places, and every row has `store_id`.

Common rules for every table:

- The primary key is `id uuid default gen_random_uuid()`. IDs are never guessable numbers.
- Money is `bigint` in **paise**. GST rates are `numeric(5,2)`.
- Times are `timestamptz`, stored in UTC and shown in `Asia/Kolkata`.
- Every table has `created_at` and `updated_at` (set by a trigger).
- Status columns use `CHECK (... IN (...))`. The reference app has a free-text role column with no check, and we won't copy that.
- **RLS is ON for every table, with no policy for `anon` / `authenticated`.** Only the server (secret key) can read or write. A leaked browser key reads nothing.
  - The reference app's `layout_settings` has a public read policy. This must **never** happen here.

---

## Platform tables

### People and companies

```sql
platform_users (
  id, role text CHECK (role IN ('master_admin','admin')),
  name, email citext UNIQUE, mobile text UNIQUE,          -- E.164, e.g. +919812345678
  password_hash text,                                      -- bcrypt cost 12
  email_verified_at, mobile_verified_at,
  status text CHECK (status IN ('invited','active','paused','closed')),
  failed_logins int, locked_until timestamptz,
  last_login_at, created_by uuid
)

admin_profiles (                                           -- company details (master-controlled)
  user_id uuid PK → platform_users,
  company_name, gstin text NULL,                           -- checked with checksum
  pan text NULL, address1, address2, city, state, state_code char(2), pincode,
  business_mobile, business_email,
  pending_change jsonb NULL                                -- admin's change request
)
```

### Stores, domains, data placement

```sql
stores (
  id, admin_id → platform_users, name, slug citext UNIQUE,
  status text CHECK (status IN ('draft','active','grace','paused','suspended')),
  data_location text CHECK (data_location IN ('shared','own')) DEFAULT 'shared',
  storage_mode  text CHECK (storage_mode  IN ('supabase','r2')) DEFAULT 'supabase',
  storage_quota_bytes bigint DEFAULT 1073741824,           -- 1 GB
  extra_product_slots int DEFAULT 0,                       -- master's per-store bonus
  currency char(3) DEFAULT 'INR', timezone DEFAULT 'Asia/Kolkata',
  went_live_at, created_by
)

store_domains (
  id, store_id, host citext UNIQUE,
  kind text CHECK (kind IN ('subdomain','custom')),
  status text CHECK (status IN ('pending','verifying','active','error','removed')),
  is_primary bool, verification jsonb, last_error text, last_checked_at
)

store_connections (                                        -- only for data_location = 'own'
  store_id PK, supabase_url text, secret_key_enc bytea, db_url_enc bytea,
  key_version int, schema_version int, bucket_name text,
  last_health jsonb, last_checked_at
)
```

### Plans and platform billing

The full rules are in [06-subscription-plans-and-limits.md](06-subscription-plans-and-limits.md).

```sql
platform_plans (
  id, code citext UNIQUE, name,
  billing_period text CHECK (billing_period IN ('monthly','quarterly','yearly')),
  period_months int CHECK (period_months IN (1,3,12)),
  price_paise bigint CHECK (price_paise >= 0),             -- fixed amount
  price_includes_gst bool DEFAULT false, gst_rate numeric(5,2) DEFAULT 18,
  max_products int NOT NULL CHECK (max_products > 0),      -- every plan MUST have a limit
  is_public bool, sort_order int, features text[],
  archived_at timestamptz NULL
)

store_subscriptions (
  id, store_id, plan_id,
  -- snapshot at purchase time (master edits do not change running subscriptions)
  plan_name, billing_period, period_months, price_paise, max_products,
  status text CHECK (status IN ('scheduled','active','grace','expired','cancelled')),
  starts_at, ends_at, grace_ends_at,
  payment_status text CHECK (payment_status IN ('unpaid','partly_paid','paid')),
  platform_invoice_id NULL, created_by, note
)
-- only one running subscription per store
CREATE UNIQUE INDEX one_running_sub ON store_subscriptions(store_id)
  WHERE status IN ('active','grace');

plan_change_requests (id, store_id, requested_by, wanted_plan_id, message,
  status CHECK (status IN ('open','done','rejected')), handled_by, handled_at)

platform_invoices (id, store_id, admin_id, invoice_no UNIQUE, fy, seller_snapshot jsonb,
  buyer_snapshot jsonb, subtotal_paise, discount_paise, tax_paise, total_paise,
  status CHECK (status IN ('issued','void')))              -- PDF rebuilt from snapshot
platform_invoice_lines (id, invoice_id, description, sac, qty, rate_paise, amount_paise)
platform_payments (id, admin_id, store_id, amount_paise, mode, reference, received_on,
  note, status CHECK (status IN ('recorded','void')), void_reason, created_by)
platform_payment_allocations (payment_id, invoice_id, amount_paise)
```

### Login, OTP, security

```sql
sessions (
  id_hash bytea PK,                                        -- SHA-256 of the cookie value
  subject_type text CHECK (subject_type IN ('platform_user','customer')),
  subject_id uuid, store_id uuid NULL,                     -- set for customers
  created_at, last_seen_at, idle_expires_at, absolute_expires_at,
  ip inet, user_agent text, device_id text, revoked_at NULL, revoke_reason
)

otp_challenges (
  id, purpose text,          -- 'login','invite','checkout','verify_manager','step_up',…
  channel text CHECK (channel IN ('whatsapp','sms','email')),
  identifier_hash bytea, store_id NULL, code_hash bytea,   -- HMAC-SHA256, never plain
  expires_at, attempts int DEFAULT 0, max_attempts int DEFAULT 5,
  consumed_at NULL, ip inet, bound_to text NULL            -- e.g. login challenge id
)

audit_log (id, actor_type, actor_id, store_id NULL, action, target_type, target_id,
  before jsonb, after jsonb, ip, user_agent, created_at)    -- insert-only
```

### Storage, messages, stats, settings

```sql
storage_objects (
  id, store_id, provider CHECK (provider IN ('supabase','r2')),
  bucket, object_key, bytes bigint,
  kind CHECK (kind IN ('product_image','logo','favicon','signature','raw_upload')),
  status CHECK (status IN ('reserved','stored','deleted')),
  reserved_until NULL, created_at
)

notification_outbox (id, store_id, channel, to_hash, to_enc, template, payload jsonb,
  status CHECK (status IN ('queued','sending','sent','failed','dead')),
  attempts, next_attempt_at, provider_message_id, last_error, idempotency_key UNIQUE)

store_daily_stats (store_id, day date, orders int, sales_paise bigint,
  new_customers int, products_count int, storage_bytes bigint, PRIMARY KEY (store_id, day))

platform_settings (key text PK, value jsonb)  -- otp channel, grace days, reminder days,
                                             -- platform company + GST, invoice prefix, SAC
```

---

## Store-data tables (same in the shared DB and in an own DB)

**Every table has `store_id`.**

**Composite foreign keys** stop rows from being mixed across stores. A child row can't point to another store's parent row:

```sql
UNIQUE (store_id, id)                                     -- on every parent table
FOREIGN KEY (store_id, product_id) REFERENCES products(store_id, id)
```

### Settings and people

```sql
store_settings (store_id PK, profile jsonb,   -- display name, logo, favicon, about
  theme jsonb,                                 -- colors, font family, font scale, radius, mode
  bill_settings jsonb,                         -- title, prefix, terms, bank, UPI id, signature,
                                               -- price_mode 'exclusive'|'inclusive', round_off
  checkout_settings jsonb, seo jsonb)

seller_managers (id, store_id, name, mobile, is_active bool,
  verified_at NULL, consent_at NULL, last_sent_at NULL)

customers (id, store_id, name, company_name, gstin NULL, mobile NULL, email NULL,
  source CHECK (source IN ('checkout','admin')), status CHECK (status IN ('active','blocked')),
  credit_note text NULL, UNIQUE (store_id, mobile), UNIQUE (store_id, email))

customer_addresses (id, store_id, customer_id, kind CHECK (kind IN ('billing','shipping')),
  address1, address2, city, state, state_code char(2), pincode, is_default)
```

### Catalog and stock

Explained in [08-product-catalog.md](08-product-catalog.md).

```sql
categories (id, store_id, parent_id NULL, name, slug, position)

products (id, store_id, sku citext, title, slug, description_html, category_id NULL,
  gst_rate numeric(5,2), hsn text, unit text DEFAULT 'pcs', min_order_qty int DEFAULT 1,
  base_price_paise bigint, mrp_paise bigint NULL,
  status CHECK (status IN ('draft','active','archived')),
  archived_reason CHECK (archived_reason IN ('manual','plan_limit')) NULL,
  position int, UNIQUE (store_id, sku), UNIQUE (store_id, slug))

product_levels (id, store_id, product_id, depth int CHECK (depth BETWEEN 1 AND 3),
  name, kind CHECK (kind IN ('color','size','other')), UNIQUE (product_id, depth))

product_nodes (id, store_id, product_id, parent_id NULL, depth int,
  value text, color_hex text NULL,
  price_paise bigint NULL,                     -- NULL = take the price from the level above
  sku citext NULL, stock int NULL,             -- only on leaf nodes
  is_active bool, position int,
  UNIQUE (product_id, parent_id, value), UNIQUE (store_id, sku))

product_images (id, store_id, product_id, node_id NULL,   -- node = a level-1 node only
  storage_object_id, variants jsonb,           -- {400:url,1000:url,2000:url}
  width, height, alt text, position smallint CHECK (position BETWEEN 0 AND 4),
  UNIQUE (node_id, position))

inventory_movements (id, store_id, node_id, delta int,
  reason CHECK (reason IN ('order','cancel','adjust','return','import','opening')),
  ref_type, ref_id, note, actor_id, created_at)
```

### Cart, orders, bills

```sql
carts (id, store_id, customer_id UNIQUE, updated_at)
cart_items (cart_id, store_id, node_id, qty, PRIMARY KEY (cart_id, node_id))

orders (id, store_id, order_no, customer_id,
  status CHECK (status IN ('placed','confirmed','packed','dispatched','delivered','cancelled','returned')),
  payment_status CHECK (payment_status IN ('unpaid','partly_paid','paid')),
  idempotency_key text, seller_snapshot jsonb, buyer_snapshot jsonb,
  place_of_supply char(2), price_mode text,
  subtotal_paise, cgst_paise, sgst_paise, igst_paise, round_off_paise, total_paise,
  notes, placed_at, UNIQUE (store_id, order_no), UNIQUE (store_id, idempotency_key))

order_items (id, store_id, order_id, product_id, node_id, sku, title, variant_label,
  hsn, gst_rate, qty, unit_price_paise, taxable_paise, tax_paise, total_paise)

order_events (id, store_id, order_id, from_status, to_status, note, actor_type, actor_id, created_at)

invoices (id, store_id, order_id UNIQUE, invoice_no, fy text, title text,
  share_token_hash bytea NULL, share_revoked_at NULL,     -- PDF is rebuilt from the
  UNIQUE (store_id, invoice_no))                           -- order snapshot, not stored

invoice_counters (store_id, fy text, last_seq int, PRIMARY KEY (store_id, fy))
```

### Accounts (ledger)

Explained in [11-accounts-and-dues.md](11-accounts-and-dues.md).

```sql
ledger_entries (id, store_id, customer_id,
  kind CHECK (kind IN ('invoice','payment','credit_note','opening_balance','reversal')),
  amount_paise bigint,            -- + = customer owes more, - = customer paid / credited
  order_id NULL, payment_id NULL, reverses_id NULL, entry_date date, note, created_by)

payments (id, store_id, customer_id, amount_paise CHECK (amount_paise > 0),
  mode CHECK (mode IN ('cash','upi','bank','cheque','other')), reference, received_on,
  note, status CHECK (status IN ('recorded','void')), void_reason, created_by)

payment_allocations (payment_id, order_id, store_id, amount_paise,
  PRIMARY KEY (payment_id, order_id))
```

- `ledger_entries` and `audit_log` **can't be updated or deleted**. A trigger raises an error on UPDATE or DELETE.

---

## Database functions (run in one transaction)

Store-data functions live in the **store migrations**, so they exist in own databases too.

| Function | What it does |
|---|---|
| `create_product(p_store_id, p_payload jsonb, p_max_products int)` | Locks the store's row in `store_settings` (`FOR UPDATE`), counts non-archived products, refuses with `PLAN_LIMIT` if full, then inserts the product + levels + nodes. |
| `restore_products(p_store_id, p_ids uuid[], p_max_products int)` | Same lock + count, then un-archives as many as fit. Returns the ones restored and the ones skipped. |
| `apply_plan_limit(p_store_id, p_keep_ids uuid[], p_max_products int)` | On a downgrade: keeps the chosen products and archives the rest with `archived_reason = 'plan_limit'`. |
| `place_order(p_store_id, p_customer_id, p_items jsonb, p_buyer jsonb, p_seller jsonb, p_idempotency_key, p_fy, p_prefix, p_price_mode)` | See [10-bills-and-whatsapp.md](10-bills-and-whatsapp.md#placing-the-order-safely). Returns the order and the bill number. |
| `change_order_status(...)` | Checks that the status move is allowed. Cancel/return puts stock back and writes a reversal ledger entry. |
| `record_payment(p_store_id, p_customer_id, p_amount, p_mode, …, p_alloc jsonb NULL)` | Inserts the payment + ledger entry, allocates oldest-first if `p_alloc` is null, and updates `orders.payment_status`. |
| `void_payment(...)` | Reversal entry, removes allocations, re-computes statuses. |
| `adjust_stock(p_store_id, p_node_id, p_delta, p_reason, p_note, p_actor)` | Changes stock and writes `inventory_movements` together. |

Platform functions:

| Function | What it does |
|---|---|
| `reserve_storage(p_store_id, p_bytes, p_quota)` | Locks the store row, sums `stored + reserved` bytes, refuses with `QUOTA_FULL` or inserts a `reserved` row (valid 15 min). |
| `confirm_storage(p_object_id, p_real_bytes)` | Turns `reserved` into `stored` with the real size. |
| `next_platform_invoice_no(p_fy)` | A counter row lock for the platform's own bills. |
| `start_subscription(...)`, `run_subscription_clock(p_now)` | See [06-subscription-plans-and-limits.md](06-subscription-plans-and-limits.md#the-subscription-clock). |

---

## Migrations

- **Versioned SQL files:** `db/platform/migrations/NNNN_name.sql` and `db/store/migrations/NNNN_name.sql`.
- Each database has a `_platform_migrations (version, name, checksum, applied_at)` table, so we always know what ran. The reference app pastes SQL by hand with no record.
- **Runner:**
  - `scripts/migrate-platform.ts` updates the platform DB.
  - `scripts/migrate-stores.ts` updates the store schema in the platform DB, **then every own database one by one**. It records success or failure per store in `store_connections.schema_version` and `last_health`.
- Migrations must be **forward-only and backward-compatible**: add columns, never rename them in one step. That way old code keeps working while own databases update one by one.
- A store whose own DB is behind on migrations is shown in red in the master panel. Its writes are blocked (reads still work) until it is updated.
- After DDL on an own DB, the runner runs `NOTIFY pgrst, 'reload schema'` so the Supabase API sees the new columns.

---

## Own Supabase setup (master admin wizard)

Screens are in [05-master-admin-panel.md](05-master-admin-panel.md#database-setup).

1. The master pastes the **project URL**, the **secret key** and the **Postgres connection string** (session pooler).
2. **Checks:**
   - The host must match `*.supabase.co` or `*.pooler.supabase.com` (this stops SSRF: no internal or private addresses).
   - SSL is required.
   - The key works.
   - The `pgcrypto` extension is present.
   - The connection can create tables.
   - Latency is shown.
3. **Run store migrations** → create the private bucket `store-media` with a 30 MB file limit and image MIME types only.
4. **Save** the secret key and DB URL encrypted with **AES-256-GCM** (`DATA_ENCRYPTION_KEYS` is a versioned list so keys can be rotated). They are never shown again; only the last 4 characters appear.
5. **Health card:** schema version, last check, row counts, storage used.

**Moving a store between the shared DB and an own DB** is a later job (Phase 5+): export, copy, check row counts, then switch `data_location`.

**Backups:**

- The platform DB uses Supabase point-in-time recovery.
- Admins with their own DB are told in writing that **backups of their project are their job**.
- A weekly logical export can be added later.
