-- Store-data tables: same schema in the shared platform DB and in an admin's own Supabase.
-- Every table has store_id; composite keys (store_id, id) stop rows being mixed across stores.

create or replace function set_updated_at() returns trigger language plpgsql as $$
begin new.updated_at = now(); return new; end $$;

create or replace function block_change() returns trigger language plpgsql as $$
begin raise exception '% rows cannot be changed or deleted', tg_table_name; end $$;

-- ── Settings and people ────────────────────────────────────────────────────────
create table store_settings (
  store_id uuid primary key,
  profile jsonb not null default '{}',
  theme jsonb not null default '{}',
  bill_settings jsonb not null default '{}',
  checkout_settings jsonb not null default '{}',
  updated_at timestamptz not null default now()
);
create trigger store_settings_updated before update on store_settings for each row execute function set_updated_at();

create table seller_managers (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null,
  name text not null,
  mobile text not null,
  is_active boolean not null default true,
  verified_at timestamptz,
  consent_at timestamptz,
  last_sent_at timestamptz,
  created_at timestamptz not null default now(),
  unique (store_id, mobile)
);

create table customers (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null,
  name text not null default '',
  company_name text,
  gstin text,
  mobile text,
  email text,
  source text not null check (source in ('checkout', 'admin')),
  status text not null default 'active' check (status in ('active', 'blocked')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (store_id, id),
  check (mobile is not null or email is not null)
);
create unique index customers_mobile_uq on customers (store_id, mobile) where mobile is not null;
create unique index customers_email_uq on customers (store_id, lower(email)) where email is not null;
create trigger customers_updated before update on customers for each row execute function set_updated_at();

create table customer_addresses (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null,
  customer_id uuid not null,
  kind text not null check (kind in ('billing', 'shipping')),
  address1 text not null,
  address2 text,
  city text not null,
  state_code char(2) not null,
  pincode text not null,
  is_default boolean not null default true,
  created_at timestamptz not null default now(),
  foreign key (store_id, customer_id) references customers (store_id, id) on delete cascade
);

-- ── Catalog ────────────────────────────────────────────────────────────────────
create table categories (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null,
  parent_id uuid references categories(id) on delete set null,
  name text not null,
  slug text not null,
  position int not null default 0,
  unique (store_id, id),
  unique (store_id, slug)
);

create table products (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null,
  sku text not null,
  title text not null,
  slug text not null,
  description_html text not null default '',
  category_id uuid,
  gst_rate numeric(5, 2) not null default 5 check (gst_rate in (0, 5, 12, 18, 28)),
  hsn text,
  unit text not null default 'pcs',
  min_order_qty int not null default 1 check (min_order_qty >= 1),
  base_price_paise bigint not null check (base_price_paise >= 0),
  mrp_paise bigint check (mrp_paise >= 0),
  low_stock_at int not null default 5,
  status text not null default 'draft' check (status in ('draft', 'active', 'archived')),
  archived_reason text check (archived_reason in ('manual', 'plan_limit')),
  position int not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (store_id, id),
  unique (store_id, slug),
  foreign key (store_id, category_id) references categories (store_id, id)
);
create unique index products_sku_uq on products (store_id, upper(sku));
create index products_store_status on products (store_id, status, position);
create trigger products_updated before update on products for each row execute function set_updated_at();

create table product_levels (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null,
  product_id uuid not null,
  depth int not null check (depth between 1 and 3),
  name text not null,
  kind text not null default 'other' check (kind in ('color', 'size', 'other')),
  unique (product_id, depth),
  foreign key (store_id, product_id) references products (store_id, id) on delete cascade
);

create table product_nodes (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null,
  product_id uuid not null,
  parent_id uuid references product_nodes(id) on delete cascade,
  depth int not null check (depth between 1 and 3),
  value text not null,
  color_hex text check (color_hex ~ '^#[0-9A-Fa-f]{6}$'),
  price_paise bigint check (price_paise >= 0),
  sku text,
  stock int,
  is_active boolean not null default true,
  position int not null default 0,
  unique (store_id, id),
  foreign key (store_id, product_id) references products (store_id, id) on delete cascade
);
create unique index product_nodes_sku_uq on product_nodes (store_id, upper(sku)) where sku is not null;
create index product_nodes_product on product_nodes (product_id);

-- gallery_id = the level-1 node (a colour), or the product itself for a simple product.
create table product_images (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null,
  product_id uuid not null,
  gallery_id uuid not null,
  storage_object_ids uuid[] not null default '{}',
  variants jsonb not null,
  width int,
  height int,
  bytes bigint not null default 0,
  alt text,
  position smallint not null check (position between 0 and 4),
  created_at timestamptz not null default now(),
  foreign key (store_id, product_id) references products (store_id, id) on delete cascade,
  constraint product_images_slot unique (gallery_id, position) deferrable initially deferred
);

create table inventory_movements (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null,
  node_id uuid not null,
  delta int not null,
  reason text not null check (reason in ('order', 'cancel', 'adjust', 'return', 'import', 'opening')),
  ref_type text,
  ref_id uuid,
  note text,
  actor_id uuid,
  created_at timestamptz not null default now()
);
create index inventory_movements_node on inventory_movements (store_id, node_id, created_at desc);

-- ── Orders and bills ───────────────────────────────────────────────────────────
create table orders (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null,
  order_no text not null,
  customer_id uuid not null,
  status text not null default 'placed'
    check (status in ('placed', 'confirmed', 'packed', 'dispatched', 'delivered', 'cancelled', 'returned')),
  payment_status text not null default 'unpaid' check (payment_status in ('unpaid', 'partly_paid', 'paid')),
  idempotency_key text not null,
  seller_snapshot jsonb not null,
  buyer_snapshot jsonb not null,
  place_of_supply char(2) not null,
  price_mode text not null check (price_mode in ('exclusive', 'inclusive')),
  subtotal_paise bigint not null,
  cgst_paise bigint not null,
  sgst_paise bigint not null,
  igst_paise bigint not null,
  round_off_paise bigint not null,
  total_paise bigint not null,
  notes text,
  internal_note text,
  placed_at timestamptz not null default now(),
  unique (store_id, id),
  unique (store_id, order_no),
  unique (store_id, idempotency_key),
  foreign key (store_id, customer_id) references customers (store_id, id)
);
create index orders_store_placed on orders (store_id, placed_at desc);
create index orders_customer on orders (store_id, customer_id, placed_at desc);

create table order_items (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null,
  order_id uuid not null,
  product_id uuid not null,
  node_id uuid,
  sku text not null,
  title text not null,
  variant_label text,
  hsn text,
  unit text not null,
  gst_rate numeric(5, 2) not null,
  qty int not null check (qty > 0),
  unit_price_paise bigint not null,
  taxable_paise bigint not null,
  cgst_paise bigint not null,
  sgst_paise bigint not null,
  igst_paise bigint not null,
  total_paise bigint not null,
  position int not null default 0,
  foreign key (store_id, order_id) references orders (store_id, id) on delete cascade
);

create table order_events (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null,
  order_id uuid not null,
  from_status text,
  to_status text not null,
  note text,
  actor_type text not null,
  actor_id uuid,
  created_at timestamptz not null default now(),
  foreign key (store_id, order_id) references orders (store_id, id) on delete cascade
);

create table invoices (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null,
  order_id uuid not null unique,
  invoice_no text not null,
  fy text not null,
  title text not null,
  share_salt text not null,
  share_revoked_at timestamptz,
  created_at timestamptz not null default now(),
  unique (store_id, invoice_no),
  foreign key (store_id, order_id) references orders (store_id, id) on delete cascade
);

create table invoice_counters (
  store_id uuid not null,
  fy text not null,
  last_seq int not null default 0,
  primary key (store_id, fy)
);

-- ── Accounts (append-only ledger) ──────────────────────────────────────────────
create table payments (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null,
  customer_id uuid not null,
  amount_paise bigint not null check (amount_paise > 0),
  mode text not null check (mode in ('cash', 'upi', 'bank', 'cheque', 'other')),
  reference text,
  received_on date not null,
  note text,
  status text not null default 'recorded' check (status in ('recorded', 'void')),
  void_reason text,
  created_by uuid,
  created_at timestamptz not null default now(),
  unique (store_id, id),
  foreign key (store_id, customer_id) references customers (store_id, id)
);

create table payment_allocations (
  payment_id uuid not null,
  order_id uuid not null,
  store_id uuid not null,
  amount_paise bigint not null check (amount_paise > 0),
  primary key (payment_id, order_id),
  foreign key (store_id, payment_id) references payments (store_id, id) on delete cascade,
  foreign key (store_id, order_id) references orders (store_id, id)
);

create table ledger_entries (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null,
  customer_id uuid not null,
  kind text not null check (kind in ('invoice', 'payment', 'credit_note', 'opening_balance', 'reversal')),
  amount_paise bigint not null,
  order_id uuid,
  payment_id uuid,
  reverses_id uuid,
  entry_date date not null,
  note text,
  created_by uuid,
  created_at timestamptz not null default now(),
  foreign key (store_id, customer_id) references customers (store_id, id)
);
create index ledger_customer on ledger_entries (store_id, customer_id, entry_date, created_at);
create trigger ledger_append_only before update or delete on ledger_entries for each row execute function block_change();

-- ── Bookkeeping ────────────────────────────────────────────────────────────────
create table carts (
  store_id uuid not null,
  customer_id uuid not null,
  items jsonb not null default '[]',
  updated_at timestamptz not null default now(),
  primary key (store_id, customer_id),
  foreign key (store_id, customer_id) references customers (store_id, id) on delete cascade
);
