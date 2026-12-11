-- A store can be connected to the SELLER'S OWN Supabase project. Its photos then go to that
-- project's Storage (bucket "store-media"), always with a 1 GB limit ("own_supabase").
-- The project keys are saved encrypted (AES-256-GCM, DATA_ENCRYPTION_KEY) and never sent to a browser.
alter table stores add column if not exists own_supabase_enc text;
alter table stores add column if not exists own_supabase_checked_at timestamptz;

alter table stores drop constraint if exists stores_storage_mode_check;
alter table stores add constraint stores_storage_mode_check check (storage_mode in ('supabase', 'r2', 'own_supabase'));
