-- Platform tables: always live in the platform database (plans/03-database.md).
-- No extensions needed: gen_random_uuid() is built into Postgres 13+.

create or replace function set_updated_at() returns trigger language plpgsql as $$
begin new.updated_at = now(); return new; end $$;

create or replace function block_change() returns trigger language plpgsql as $$
begin raise exception '% rows cannot be changed or deleted', tg_table_name; end $$;

-- ── People and companies ───────────────────────────────────────────────────────
create table platform_users (
  id uuid primary key default gen_random_uuid(),
  role text not null check (role in ('master_admin', 'admin')),
  name text not null check (length(name) between 2 and 80),
  email text not null,
  mobile text,
  password_hash text,
  email_verified_at timestamptz,
  mobile_verified_at timestamptz,
  status text not null default 'invited' check (status in ('invited', 'active', 'paused', 'closed')),
  failed_logins int not null default 0,
  locked_until timestamptz,
  last_login_at timestamptz,
  created_by uuid references platform_users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index platform_users_email_uq on platform_users (lower(email));
create unique index platform_users_mobile_uq on platform_users (mobile) where mobile is not null;
create trigger platform_users_updated before update on platform_users for each row execute function set_updated_at();

create table admin_profiles (
  user_id uuid primary key references platform_users(id) on delete cascade,
  company_name text not null,
  gstin text,
  pan text,
  address1 text not null,
  address2 text,
  city text not null,
  state_code char(2) not null,
  pincode text not null check (pincode ~ '^[1-9][0-9]{5}$'),
  business_mobile text,
  business_email text,
  pending_change jsonb,
  updated_at timestamptz not null default now()
);
create trigger admin_profiles_updated before update on admin_profiles for each row execute function set_updated_at();

create table invites (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references platform_users(id) on delete cascade,
  token_hash text not null unique,
  expires_at timestamptz not null,
  used_at timestamptz,
  created_at timestamptz not null default now()
);

-- ── Stores and domains ─────────────────────────────────────────────────────────
create table stores (
  id uuid primary key default gen_random_uuid(),
  admin_id uuid not null references platform_users(id),
  name text not null check (length(name) between 2 and 80),
  slug text not null,
  status text not null default 'draft' check (status in ('draft', 'active', 'grace', 'paused', 'suspended')),
  data_location text not null default 'shared' check (data_location in ('shared', 'own')),
  storage_mode text not null default 'supabase' check (storage_mode in ('supabase', 'r2')),
  storage_quota_bytes bigint not null default 1073741824 check (storage_quota_bytes > 0),
  extra_product_slots int not null default 0 check (extra_product_slots >= 0),
  currency char(3) not null default 'INR',
  timezone text not null default 'Asia/Kolkata',
  pause_reason text,
  went_live_at timestamptz,
  created_by uuid references platform_users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index stores_slug_uq on stores (lower(slug));
create index stores_admin_idx on stores (admin_id);
create trigger stores_updated before update on stores for each row execute function set_updated_at();

create table store_domains (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references stores(id) on delete cascade,
  host text not null,
  kind text not null check (kind in ('subdomain', 'custom')),
  status text not null default 'pending' check (status in ('pending', 'verifying', 'active', 'error', 'removed')),
  is_primary boolean not null default false,
  verification jsonb,
  last_error text,
  last_checked_at timestamptz,
  created_at timestamptz not null default now()
);
create unique index store_domains_host_uq on store_domains (lower(host)) where status <> 'removed';

-- ── Plans and subscriptions (plans/06) ─────────────────────────────────────────
create table platform_plans (
  id uuid primary key default gen_random_uuid(),
  code text not null,
  name text not null,
  billing_period text not null check (billing_period in ('monthly', 'quarterly', 'yearly')),
  period_months int not null check (period_months in (1, 3, 12)),
  price_paise bigint not null check (price_paise >= 0),
  price_includes_gst boolean not null default false,
  gst_rate numeric(5, 2) not null default 18,
  max_products int not null check (max_products > 0),
  is_public boolean not null default true,
  sort_order int not null default 0,
  features text[] not null default '{}',
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check ((billing_period = 'monthly' and period_months = 1) or (billing_period = 'quarterly' and period_months = 3)
      or (billing_period = 'yearly' and period_months = 12))
);
create unique index platform_plans_code_uq on platform_plans (lower(code));
create trigger platform_plans_updated before update on platform_plans for each row execute function set_updated_at();

create table store_subscriptions (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references stores(id) on delete cascade,
  plan_id uuid not null references platform_plans(id),
  plan_name text not null,
  billing_period text not null,
  period_months int not null,
  price_paise bigint not null,
  discount_paise bigint not null default 0 check (discount_paise >= 0),
  max_products int not null check (max_products > 0),
  status text not null check (status in ('scheduled', 'active', 'grace', 'expired', 'cancelled')),
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  grace_ends_at timestamptz,
  payment_status text not null default 'unpaid' check (payment_status in ('unpaid', 'partly_paid', 'paid')),
  due_on date,
  created_by uuid references platform_users(id),
  note text,
  created_at timestamptz not null default now(),
  check (ends_at > starts_at)
);
create unique index one_running_sub on store_subscriptions (store_id) where status in ('active', 'grace');
create index store_subscriptions_store_idx on store_subscriptions (store_id, starts_at desc);

create table plan_change_requests (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references stores(id) on delete cascade,
  requested_by uuid not null references platform_users(id),
  wanted_plan_id uuid references platform_plans(id),
  kind text not null check (kind in ('renew', 'change')),
  message text,
  status text not null default 'open' check (status in ('open', 'done', 'rejected')),
  handled_by uuid references platform_users(id),
  handled_at timestamptz,
  created_at timestamptz not null default now()
);

create table platform_payments (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references stores(id) on delete cascade,
  subscription_id uuid references store_subscriptions(id),
  amount_paise bigint not null check (amount_paise > 0),
  mode text not null check (mode in ('cash', 'upi', 'bank', 'cheque', 'razorpay', 'other')),
  reference text,
  received_on date not null,
  note text,
  status text not null default 'recorded' check (status in ('recorded', 'void')),
  void_reason text,
  created_by uuid references platform_users(id),
  created_at timestamptz not null default now()
);

-- ── Login, OTP, limits, audit ──────────────────────────────────────────────────
create table sessions (
  id_hash text primary key,
  subject_type text not null check (subject_type in ('platform_user', 'customer')),
  subject_id uuid not null,
  store_id uuid references stores(id) on delete cascade,
  created_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  idle_expires_at timestamptz not null,
  absolute_expires_at timestamptz not null,
  step_up_at timestamptz,
  ip text,
  user_agent text,
  revoked_at timestamptz,
  revoke_reason text
);
create index sessions_subject_idx on sessions (subject_type, subject_id) where revoked_at is null;

create table known_devices (
  user_id uuid not null references platform_users(id) on delete cascade,
  device_hash text not null,
  last_seen_at timestamptz not null default now(),
  primary key (user_id, device_hash)
);

create table otp_challenges (
  id uuid primary key default gen_random_uuid(),
  purpose text not null,
  channel text not null check (channel in ('whatsapp', 'sms', 'email')),
  identifier_hash text not null,
  store_id uuid,
  subject_id uuid,
  code_hash text not null,
  expires_at timestamptz not null,
  attempts int not null default 0,
  max_attempts int not null default 5,
  consumed_at timestamptz,
  bound_to text,
  payload jsonb,
  ip text,
  created_at timestamptz not null default now()
);
create index otp_challenges_lookup on otp_challenges (identifier_hash, purpose, created_at desc);

create table rate_limits (
  key text not null,
  window_start timestamptz not null,
  count int not null default 0,
  primary key (key, window_start)
);

create table audit_log (
  id uuid primary key default gen_random_uuid(),
  actor_type text not null,
  actor_id uuid,
  store_id uuid,
  action text not null,
  target_type text,
  target_id text,
  before jsonb,
  after jsonb,
  ip text,
  created_at timestamptz not null default now()
);
create index audit_log_store_idx on audit_log (store_id, created_at desc);
create trigger audit_log_append_only before update or delete on audit_log for each row execute function block_change();

-- ── Storage, messages, settings ────────────────────────────────────────────────
create table storage_objects (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references stores(id) on delete cascade,
  provider text not null check (provider in ('local', 'supabase', 'r2')),
  object_key text not null,
  bytes bigint not null check (bytes >= 0),
  kind text not null check (kind in ('product_image', 'logo', 'favicon', 'signature', 'raw_upload')),
  status text not null check (status in ('reserved', 'stored', 'deleted')),
  reserved_until timestamptz,
  meta jsonb,
  created_at timestamptz not null default now()
);
create index storage_objects_store_idx on storage_objects (store_id, status);

create table notification_outbox (
  id uuid primary key default gen_random_uuid(),
  store_id uuid references stores(id) on delete cascade,
  channel text not null check (channel in ('whatsapp', 'sms', 'email')),
  to_masked text not null,
  to_enc text not null,
  template text not null,
  payload jsonb not null default '{}',
  status text not null default 'queued' check (status in ('queued', 'sending', 'sent', 'failed', 'dead')),
  attempts int not null default 0,
  next_attempt_at timestamptz not null default now(),
  provider_message_id text,
  last_error text,
  idempotency_key text not null unique,
  created_at timestamptz not null default now(),
  sent_at timestamptz
);
create index notification_outbox_due on notification_outbox (status, next_attempt_at);

create table platform_settings (
  key text primary key,
  value jsonb not null,
  updated_at timestamptz not null default now()
);
