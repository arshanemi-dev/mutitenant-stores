-- Master admin limits.
--   admin_profiles.max_stores: how many stores a seller may have (null = no limit).
--   stores.product_limit: exact product limit for one store, set by the master; it replaces
--   "plan limit + extra products" while set (null = follow the plan).
alter table admin_profiles add column if not exists max_stores int check (max_stores is null or max_stores >= 1);
alter table stores add column if not exists product_limit int check (product_limit is null or product_limit >= 1);
