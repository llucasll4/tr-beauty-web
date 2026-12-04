\set ON_ERROR_STOP on
-- Runs after the social portfolio regression on its isolated database.
begin;
insert into public.portfolio_photos(id,image_path)
values ('00000000-0000-4000-8000-000000000099','works/legacy.jpg');
-- Mirror the existing production public-read / admin-write model.
alter table public.portfolio_photos enable row level security;
create policy portfolio_public_read on public.portfolio_photos for select to anon,authenticated using (true);
create policy portfolio_admin_write on public.portfolio_photos for update to authenticated using ((select auth.uid())='00000000-0000-4000-8000-000000000002') with check ((select auth.uid())='00000000-0000-4000-8000-000000000002');
grant update on public.portfolio_photos to authenticated;
\ir ../../supabase/migrations/20261204141307_growth_portfolio_image_variants.sql
do $$begin
  if (select image_variants from public.portfolio_photos)<>'{}'::jsonb then raise exception 'legacy default changed';end if;
  if has_table_privilege('anon','public.portfolio_photos','UPDATE') then raise exception 'anonymous update grant';end if;
end$$;
set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',true);
do $$begin
  update public.portfolio_photos set image_variants='{"bad":true}';
  if found then raise exception 'client wrote portfolio metadata';end if;
end$$;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000002',true);
update public.portfolio_photos set image_variants='{"works/legacy.jpg":{"thumb":"works/variants/test/thumb.webp","feed":"works/legacy.jpg","detail":"works/legacy.jpg"}}';
do $$begin
  if (select image_path from public.portfolio_photos)<>'works/legacy.jpg' then raise exception 'master replaced';end if;
  begin
    update public.portfolio_photos set image_variants='[]';
    raise exception 'non-object accepted';
  exception when check_violation then null;end;
  begin
    update public.portfolio_photos set image_variants=jsonb_build_object('x',repeat('x',18001));
    raise exception 'oversized metadata accepted';
  exception when check_violation then null;end;
end$$;
reset role;
set role anon;
do $$begin
  if (select image_variants->'works/legacy.jpg'->>'thumb' from public.portfolio_photos) is distinct from 'works/variants/test/thumb.webp' then raise exception 'public variant unreadable';end if;
end$$;
reset role;
rollback;
