-- Store home page hero: the seller can upload a wide banner photo (Settings → Store details → Hero).
-- Its files are counted in the store's storage like logos and product photos.
alter table storage_objects drop constraint if exists storage_objects_kind_check;
alter table storage_objects add constraint storage_objects_kind_check
  check (kind in ('product_image', 'logo', 'hero', 'favicon', 'signature', 'raw_upload'));
