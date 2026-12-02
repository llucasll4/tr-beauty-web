\set ON_ERROR_STOP on
-- Fresh disposable database. No production data or real accounts.
create schema auth;
create schema private;
create function auth.uid() returns uuid language sql stable as $$
  select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid
$$;
grant usage on schema auth to authenticated;
create table auth.users(id uuid primary key);
insert into auth.users values ('00000000-0000-4000-8000-000000000001'),('00000000-0000-4000-8000-000000000002');
create table public.portfolio_photos(id uuid primary key, image_path text not null);
insert into public.portfolio_photos values ('00000000-0000-4000-8000-000000000099','works/legacy.jpg');
grant select on public.portfolio_photos to anon,authenticated;
\ir ../../supabase/migrations/20261202224536_phase4_portfolio_social.sql
do $$begin
  if (select cardinality(extra_image_paths) from public.portfolio_photos)<>0 then raise exception 'legacy cover changed';end if;
  if has_table_privilege('anon','public.portfolio_reactions','SELECT') then raise exception 'anonymous reaction disclosure';end if;
  if has_table_privilege('authenticated','public.portfolio_reactions','UPDATE') then raise exception 'unexpected UPDATE grant';end if;
end$$;
set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',false);
insert into public.portfolio_reactions(photo_id,kind) values ('00000000-0000-4000-8000-000000000099','like'),('00000000-0000-4000-8000-000000000099','save');
insert into public.portfolio_reactions(photo_id,kind) values ('00000000-0000-4000-8000-000000000099','like') on conflict do nothing;
do $$begin
  if (select like_count from public.portfolio_photos)<>1 then raise exception 'duplicate like or save changed count';end if;
  begin
    insert into public.portfolio_reactions(user_id,photo_id,kind) values ('00000000-0000-4000-8000-000000000002','00000000-0000-4000-8000-000000000099','like');
    raise exception 'forged user accepted';
  exception when insufficient_privilege then null;end;
end$$;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000002',false);
do $$begin
  if exists(select 1 from public.portfolio_reactions) then raise exception 'cross account disclosure';end if;
  delete from public.portfolio_reactions;
  if (select like_count from public.portfolio_photos)<>1 then raise exception 'cross account delete';end if;
end$$;
insert into public.portfolio_reactions(photo_id,kind) values ('00000000-0000-4000-8000-000000000099','like');
do $$begin if (select like_count from public.portfolio_photos)<>2 then raise exception 'second like not counted';end if;end$$;
delete from public.portfolio_reactions where kind='like';
do $$begin if (select like_count from public.portfolio_photos)<>1 then raise exception 'unlike failed';end if;end$$;
reset role;
delete from public.portfolio_photos;
do $$begin if exists(select 1 from public.portfolio_reactions) then raise exception 'orphan reactions';end if;end$$;
