-- ════════════════════════════════════════════════════════════════════════════
-- mutitenant-stores — START DATA for a new platform (run once, after 01_schema.sql)
--
-- Makes: YOUR master admin login, the three plans (Monthly 30 / Quarterly 50 / Yearly 100 products)
-- and two platform settings. No demo admins, stores, products or orders.
--
-- 1. Change the four values under "your details" below.
-- 2. Supabase → SQL Editor → paste this whole file → Run.
-- The password is saved as a bcrypt hash (pgcrypto), the same kind the app makes. Running it again
-- changes nothing that already exists.
-- ════════════════════════════════════════════════════════════════════════════

begin;

-- Supabase keeps pgcrypto in the "extensions" schema; this line is a no-op there.
create schema if not exists extensions;
create extension if not exists pgcrypto with schema extensions;

do $start$
declare
  -- ── your details ───────────────────────────────────────────────────────────
  v_name     text := 'Your Name';
  v_email    text := 'you@yourcompany.com';
  v_mobile   text := '+919876543210';      -- +91 and 10 digits; the WhatsApp login code goes here
  v_password text := 'Change-Me-12345';    -- at least 10 characters, with letters and numbers
  -- ───────────────────────────────────────────────────────────────────────────
begin
  if v_email = 'you@yourcompany.com' or v_password = 'Change-Me-12345' or v_mobile = '+919876543210' then
    raise exception 'Fill in your name, email, mobile and password at the top of 02_start_data.sql first';
  end if;
  if length(trim(v_name)) < 2 then raise exception 'Name: at least 2 letters'; end if;
  if v_email !~ '^[^\s@]+@[^\s@]+\.[^\s@]{2,}$' then raise exception 'Email does not look right: %', v_email; end if;
  if v_mobile !~ '^\+91[6-9][0-9]{9}$' then raise exception 'Mobile must look like +919876543210 (got %)', v_mobile; end if;
  if length(v_password) < 10 or v_password !~ '[A-Za-z]' or v_password !~ '[0-9]' then
    raise exception 'Password: at least 10 characters, with letters and numbers';
  end if;

  if exists (select 1 from platform_users where role = 'master_admin') then
    raise notice 'A master admin already exists — not adding another one.';
  else
    insert into platform_users (role, name, email, mobile, password_hash, status, email_verified_at, mobile_verified_at)
    values ('master_admin', trim(v_name), lower(trim(v_email)), v_mobile,
            extensions.crypt(v_password, extensions.gen_salt('bf', 12)), 'active', now(), now());
    raise notice 'Master admin % added.', lower(trim(v_email));
  end if;
end $start$;

-- Plans: fixed price per period and a product limit on every plan.
-- Example prices (₹999 / ₹2,499 / ₹8,999, GST extra) — change them here or later in the master panel → Plans.
insert into platform_plans (code, name, billing_period, period_months, price_paise, price_includes_gst, max_products, is_public, features, sort_order) values
  ('monthly',   'Monthly',   'monthly',   1,  99900, false,  30, true, array['30 products live', 'Bills on WhatsApp', 'Customer dues and accounts'], 0),
  ('quarterly', 'Quarterly', 'quarterly', 3, 249900, false,  50, true, array['50 products live', 'Bills on WhatsApp', 'Save 17% vs monthly'], 1),
  ('yearly',    'Yearly',    'yearly',   12, 899900, false, 100, true, array['100 products live', 'Bills on WhatsApp', 'Best value: save 25%'], 2)
on conflict do nothing;

-- Days a store keeps selling after its plan ends, and when reminders go out before the end.
insert into platform_settings (key, value) values
  ('grace_days', '7'::jsonb),
  ('reminder_days', '[7, 3, 1]'::jsonb)
on conflict (key) do nothing;

commit;
