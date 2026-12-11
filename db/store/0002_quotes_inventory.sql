-- Quotation orders, invoices made by the seller, and inventory (plans/16-quotes-themes-inventory.md).
-- Existing orders were placed and billed in one step; they stay valid as they are.

-- ── Orders: an order starts "pending" (an open order / quotation) ─────────────
alter table orders drop constraint orders_status_check;
alter table orders add constraint orders_status_check
  check (status in ('pending', 'placed', 'confirmed', 'packed', 'dispatched', 'delivered', 'cancelled', 'returned'));

alter table orders add column version int not null default 1;            -- every save bumps it; stale saves are refused
alter table orders add column share_salt text;                           -- signs the quotation link; change it to revoke
update orders set share_salt = md5(random()::text || clock_timestamp()::text || id::text) where share_salt is null;
alter table orders alter column share_salt set not null;
alter table orders add column discount_kind text check (discount_kind in ('pct', 'amount'));
alter table orders add column discount_value numeric(14, 2) not null default 0 check (discount_value >= 0); -- % or paise
alter table orders add column items_total_paise bigint not null default 0; -- rate × qty, before any discount
alter table orders add column discount_paise bigint not null default 0;    -- all discounts (line % + order discount)
alter table orders add column seller_note text;
alter table orders add column confirmed_at timestamptz;                  -- when the buyer confirmed
alter table orders add column updated_at timestamptz not null default now();
update orders o set
  items_total_paise = (select coalesce(sum(i.unit_price_paise * i.qty), 0) from order_items i where i.order_id = o.id),
  confirmed_at = o.placed_at
where o.status <> 'pending';
create trigger orders_updated before update on orders for each row execute function set_updated_at();

-- One open order per buyer per store: more "add to cart" goes into it.
create unique index one_open_order on orders (store_id, customer_id) where status = 'pending';

alter table order_items add column discount_pct numeric(5, 2) not null default 0 check (discount_pct between 0 and 100);
alter table order_items add column discount_paise bigint not null default 0 check (discount_paise >= 0); -- line % + share of the order discount
alter table order_items add column list_price_paise bigint;  -- catalog price when the line was added (shows seller changes)
alter table order_items add column image_url text;           -- photo shown on the quotation and order pages

-- Order numbers (ORD-00001…), separate from invoice numbers.
create table order_counters (
  store_id uuid primary key,
  last_seq int not null default 0
);

-- ── Inventory ────────────────────────────────────────────────────────────────
alter table inventory_movements drop constraint inventory_movements_reason_check;
alter table inventory_movements add constraint inventory_movements_reason_check
  check (reason in ('order', 'cancel', 'adjust', 'return', 'import', 'opening', 'purchase', 'damage', 'correction', 'reopen'));
alter table inventory_movements alter column node_id drop not null;     -- simple products have no option node
alter table inventory_movements add column product_id uuid;
alter table inventory_movements add column stock_after int;
update inventory_movements m set product_id = n.product_id from product_nodes n where n.id = m.node_id;
create index inventory_movements_product on inventory_movements (store_id, product_id, created_at desc);

-- Products without colours/sizes can now keep stock too (null = not tracked).
alter table products add column stock int;
