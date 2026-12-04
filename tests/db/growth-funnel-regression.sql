\set ON_ERROR_STOP on
-- Fresh disposable DB, synthetic visits only.
create schema auth;
create schema private;
grant usage on schema auth,private to authenticated;
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
create function private.is_admin() returns boolean language sql stable as $$select auth.uid()='00000000-0000-4000-8000-000000000002'::uuid$$;
\ir ../../supabase/migrations/20261204142431_growth_funnel_analytics.sql
set role anon;
insert into public.growth_funnel_events(visit_id,stage) values ('00000000-0000-4000-8000-000000000101','home_view'),('00000000-0000-4000-8000-000000000101','booking_started'),('00000000-0000-4000-8000-000000000102','home_view');
do $$begin
  begin perform count(*) from public.growth_funnel_events;raise exception 'raw read allowed';exception when insufficient_privilege then null;end;
  begin perform public.growth_funnel_summary(7);raise exception 'anonymous report allowed';exception when insufficient_privilege then null;end;
  begin insert into public.growth_funnel_events(visit_id,stage) values ('00000000-0000-4000-8000-000000000101','home_view');raise exception 'duplicate accepted';exception when unique_violation then null;end;
  begin insert into public.growth_funnel_events(visit_id,stage) values ('00000000-0000-4000-8000-000000000101','unknown');raise exception 'invalid stage accepted';exception when check_violation then null;end;
  begin insert into public.growth_funnel_events(visit_id,stage,created_at) values ('00000000-0000-4000-8000-000000000101','auth_started',now());raise exception 'client timestamp allowed';exception when insufficient_privilege then null;end;
end$$;
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',false);
insert into public.growth_funnel_events(visit_id,stage) values ('00000000-0000-4000-8000-000000000101','booking_submitted');
do $$begin
  begin perform public.growth_funnel_summary(7);raise exception 'client report allowed';exception when insufficient_privilege then null;end;
end$$;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000002',false);
do $$declare r jsonb;begin
  r:=public.growth_funnel_summary(7);
  if r->'stages'->>'home_view' is distinct from '2' or r->'stages'->>'booking_submitted' is distinct from '1' then raise exception 'incorrect aggregation: %',r;end if;
  begin perform count(*) from public.growth_funnel_events;raise exception 'admin raw read allowed';exception when insufficient_privilege then null;end;
  begin perform public.growth_funnel_summary(365);raise exception 'invalid period accepted';exception when invalid_parameter_value then null;end;
end$$;
reset role;
update private.growth_funnel_quota set used=5000;
set role anon;
do $$begin
  begin insert into public.growth_funnel_events(visit_id,stage) values ('00000000-0000-4000-8000-000000000103','home_view');raise exception 'quota bypassed';exception when program_limit_exceeded then null;end;
end$$;
reset role;
select 'PASS consented funnel permissions, deduplication, aggregate and quota';
