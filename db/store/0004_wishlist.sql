-- Wishlist: products a logged-in buyer saved for later. One row per buyer + product, per store.
create table if not exists wishlist_items (
  store_id uuid not null,
  customer_id uuid not null,
  product_id uuid not null,
  created_at timestamptz not null default now(),
  primary key (store_id, customer_id, product_id),
  foreign key (store_id, customer_id) references customers (store_id, id) on delete cascade,
  foreign key (store_id, product_id) references products (store_id, id) on delete cascade
);
create index if not exists wishlist_items_recent_idx on wishlist_items (store_id, customer_id, created_at desc);

-- Same lock as 0003: no Supabase Data API access (the API roles already have no default rights).
alter table wishlist_items enable row level security;
