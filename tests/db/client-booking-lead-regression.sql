\set ON_ERROR_STOP on
-- Disposable database: test the exact migration with a deterministic transaction clock.
begin;
create schema if not exists private;
\ir ../../supabase/migrations/20261202233634_client_booking_45_min_lead.sql
do $test$
declare
  v_now timestamptz:=now();
  v_day date:=(now() at time zone 'America/Sao_Paulo')::date;
  v_day2 date:=((now()+interval '45 minutes') at time zone 'America/Sao_Paulo')::date;
  v_service uuid:='00000000-0000-4000-8000-000000000060';
  v_client uuid:='00000000-0000-4000-8000-000000000001';
  v_admin uuid:='00000000-0000-4000-8000-000000000099';
  v_admin_slots timestamptz[];
  v_client_slots timestamptz[];
  v_expected timestamptz[];
  v_message text;
  d date;
begin
  insert into public.profiles(id,role) values(v_admin,'admin');
  update public.business_hours set enabled=true,opens_at='00:00',closes_at='23:59:59';
  -- For each day, client availability must equal admin availability filtered
  -- to >= 45 minutes, regardless of midnight or the weekday's closing rule.
  foreach d in array array[v_day,v_day2,v_day+1] loop
    perform set_config('request.jwt.claim.sub',v_admin::text,true);
    select coalesce(array_agg(starts_at order by starts_at),'{}') into v_admin_slots
      from public.available_slots(v_service,d);
    select coalesce(array_agg(t order by t),'{}') into v_expected
      from unnest(v_admin_slots) t where t>=v_now+interval '45 minutes';
    perform set_config('request.jwt.claim.sub',v_client::text,true);
    select coalesce(array_agg(starts_at order by starts_at),'{}') into v_client_slots
      from public.available_slots(v_service,d);
    if v_client_slots is distinct from v_expected then raise exception 'lead-time mismatch';end if;
  end loop;
  begin
    perform public.book_appointment(v_service,v_now+interval '44 minutes 59 seconds');
    raise exception 'early booking accepted';
  exception when invalid_parameter_value then
    get stacked diagnostics v_message=message_text;
    if v_message not like '%45 minutos de antecedência%' then raise exception 'wrong early booking error: %',v_message;end if;
  end;
  begin
    perform public.book_appointment_with_points(v_service,v_now+interval '44 minutes 59 seconds');
    raise exception 'early points booking accepted';
  exception when invalid_parameter_value then
    get stacked diagnostics v_message=message_text;
    if v_message not like '%45 minutos de antecedência%' then raise exception 'wrong early points booking error: %',v_message;end if;
  end;
  -- Explicitly prove the 45-minute boundary is inclusive when a slot fits.
  if (v_now+interval '45 minutes') at time zone 'America/Sao_Paulo' <
      v_day2+time '22:00' then
    update public.business_hours set opens_at=((v_now+interval '45 minutes') at time zone 'America/Sao_Paulo')::time
      where weekday=extract(dow from v_day2);
    if not exists(select 1 from public.available_slots(v_service,v_day2) where starts_at=v_now+interval '45 minutes') then
      raise exception 'exact 45-minute slot not offered';
    end if;
    perform public.book_appointment(v_service,v_now+interval '45 minutes');
  end if;
  raise notice 'PASS: client minimum lead, admin availability, midnight, inclusive boundary and direct booking guard';
end;
$test$;
rollback;
