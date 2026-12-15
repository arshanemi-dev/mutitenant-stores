-- A product can be in many categories (Sarees, Cotton, New arrivals…). Sellers manage a simple list
-- (categories.position = order on the store's home page). products.category_id is no longer used.
create table if not exists product_categories (
  store_id uuid not null,
  product_id uuid not null,
  category_id uuid not null,
  primary key (product_id, category_id),
  foreign key (store_id, product_id) references products (store_id, id) on delete cascade,
  foreign key (store_id, category_id) references categories (store_id, id) on delete cascade
);
create index if not exists product_categories_category_idx on product_categories (store_id, category_id);

-- Keep any category already set the old way.
insert into product_categories (store_id, product_id, category_id)
  select store_id, id, category_id from products where category_id is not null
  on conflict do nothing;

-- Same lock as 0003: no Supabase Data API access.
alter table product_categories enable row level security;
