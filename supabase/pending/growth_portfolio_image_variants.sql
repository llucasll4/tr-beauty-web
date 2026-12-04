-- Additive public portfolio metadata; existing RLS continues to govern all writes.
-- Apply to production only after approval and isolated DB regression.
alter table public.portfolio_photos
  add column if not exists image_variants jsonb not null default '{}'::jsonb;
alter table public.portfolio_photos
  add constraint portfolio_image_variants_object
  check (jsonb_typeof(image_variants)='object' and octet_length(image_variants::text)<=18000);
