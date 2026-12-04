\set ON_ERROR_STOP on
begin;
create schema if not exists private;
\ir ../../supabase/migrations/20261202233634_client_booking_45_min_lead.sql
-- Capture pre-refactor behavior under actual client/admin roles.
insert into public.profiles(id,role) values ('00000000-0000-4000-8000-000000000099','admin');
create temporary table old_slots(role text,service_id uuid,day date,starts_at timestamptz);
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',true);
insert into old_slots
select 'client',s.id,d::date,slot.starts_at from public.services s cross join generate_series((now() at time zone 'America/Sao_Paulo')::date::timestamp,((now() at time zone 'America/Sao_Paulo')::date+7)::timestamp,interval '1 day') d cross join lateral public.available_slots(s.id,d::date) slot;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000099',true);
insert into old_slots
select 'admin',s.id,d::date,slot.starts_at from public.services s cross join generate_series((now() at time zone 'America/Sao_Paulo')::date::timestamp,((now() at time zone 'America/Sao_Paulo')::date+7)::timestamp,interval '1 day') d cross join lateral public.available_slots(s.id,d::date) slot;
\ir ../../supabase/migrations/20261204145659_public_booking_availability.sql
do $$declare r text; uid uuid; service uuid; d date; expected timestamptz[]; actual timestamptz[];begin
  foreach r in array array['client','admin'] loop
    uid:=case when r='admin' then '00000000-0000-4000-8000-000000000099'::uuid else '00000000-0000-4000-8000-000000000001'::uuid end;
    perform set_config('request.jwt.claim.sub',uid::text,true);
    for service in select id from public.services loop
      for d in select ((now() at time zone 'America/Sao_Paulo')::date+i) from generate_series(0,7) i loop
        select coalesce(array_agg(starts_at order by starts_at),'{}') into expected from old_slots where role=r and service_id=service and day=d;
        select coalesce(array_agg(starts_at order by starts_at),'{}') into actual from public.available_slots(service,d);
        if actual is distinct from expected then raise exception 'authenticated behavior changed';end if;
        if r='client' then
          perform set_config('request.jwt.claim.sub','',true);
          select coalesce(array_agg(starts_at order by starts_at),'{}') into actual from public.public_available_slots(service,d);
          if actual is distinct from expected then raise exception 'guest differs from client';end if;
          perform set_config('request.jwt.claim.sub',uid::text,true);
        end if;
      end loop;
    end loop;
  end loop;
end$$;
select set_config('request.jwt.claim.sub','',true);
-- Inspect grants as the fixture owner: resolving a private schema name as anon
-- itself requires USAGE, which must remain denied.
do $$begin
  if has_schema_privilege('anon','private','USAGE') then raise exception 'private schema exposed';end if;
  if has_function_privilege('anon','private.booking_slots_core(uuid,date,boolean)','EXECUTE') then raise exception 'core executable';end if;
  if has_table_privilege('anon','private.public_slots_quota','SELECT,UPDATE,INSERT,DELETE') then raise exception 'quota exposed';end if;
end$$;
set local role anon;
do $$declare d date:=(now() at time zone 'America/Sao_Paulo')::date; s uuid:='00000000-0000-4000-8000-000000000060';begin
  perform public.public_available_slots(s,d);
  begin perform public.available_slots(s,d);raise exception 'anonymous private RPC allowed';exception when insufficient_privilege then null;end;
  begin perform public.public_available_slots(s,d+30);raise exception 'horizon bypassed';exception when invalid_parameter_value then null;end;
  begin perform public.book_appointment(s,now()+interval '1 day');raise exception 'anonymous booking allowed';exception when insufficient_privilege then null;end;
  begin perform private.booking_slots_core(s,d,true);raise exception 'direct core call allowed';exception when insufficient_privilege then null;end;
  begin perform count(*) from private.public_slots_quota;raise exception 'quota readable';exception when insufficient_privilege then null;end;
end$$;
reset role;
update private.public_slots_quota set used=120,minute_start=date_trunc('minute',clock_timestamp())+interval '1 minute';
set local role anon;
do $$begin
  begin perform public.public_available_slots('00000000-0000-4000-8000-000000000060',(now() at time zone 'America/Sao_Paulo')::date);raise exception 'quota bypassed';exception when program_limit_exceeded then null;end;
end$$;
reset role;
rollback;
select 'PASS public slots parity, horizon, permissions and quota';
