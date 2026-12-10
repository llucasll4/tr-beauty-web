\set ON_ERROR_STOP on
-- An existing reservation must not be erased or prevented from being cancelled.
insert into public.appointments(id,client_id,service_id,starts_at,ends_at,status,price_at_booking)
values('00000000-0000-4000-8000-000000007001','00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000060','2026-12-29T16:00:00Z','2026-12-29T17:00:00Z','confirmed',60);
\ir ../../supabase/pending/january_opening_rent.sql
do $$begin
 if (select count(*) from public.appointments where id='00000000-0000-4000-8000-000000007001')<>1 then raise exception 'prior appointment was changed';end if;
 update public.appointments set status='cancelled' where id='00000000-0000-4000-8000-000000007001';
 begin
  insert into public.appointments(client_id,service_id,starts_at,ends_at,status,price_at_booking)
  values('00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000060','2027-01-01T02:59:59Z','2027-01-01T04:00:00Z','pending',60);
  raise exception 'early insert accepted';
 exception when check_violation then
  if sqlerrm not like '%01/01/2027%' then raise;end if;
 end;
 insert into public.appointments(id,client_id,service_id,starts_at,ends_at,status,price_at_booking)
 values('00000000-0000-4000-8000-000000007002','00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000060','2027-01-01T03:00:00Z','2027-01-01T04:00:00Z','cancelled',60);
 begin
  update public.appointments set starts_at='2027-01-01T02:59:59Z' where id='00000000-0000-4000-8000-000000007002';
  raise exception 'early changed start accepted';
 exception when check_violation then
  if sqlerrm not like '%01/01/2027%' then raise;end if;
 end;
end$$;
-- Test the cutoff even when executing this regression after opening.
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',false);
do $$begin
 if exists(select 1 from public.available_slots('00000000-0000-4000-8000-000000000060',date '2026-12-31')) then raise exception 'early authenticated slots exposed';end if;
 if exists(select 1 from private.booking_slots_core('00000000-0000-4000-8000-000000000060',date '2026-12-31',true)) then raise exception 'early admin slots exposed';end if;
 if (now() at time zone 'America/Sao_Paulo')::date between date '2026-12-03' and date '2026-12-31' then
  if exists(select 1 from public.public_available_slots('00000000-0000-4000-8000-000000000060',date '2026-12-31')) then raise exception 'early public slots exposed';end if;
  if not exists(select 1 from public.public_available_slots('00000000-0000-4000-8000-000000000060',date '2027-01-01')) then raise exception 'January opening slots missing';end if;
 end if;
end$$;
\ir phase3-finance-regression.sql
set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000002',false);
do $$declare v jsonb;begin
 v:=public.p3_financial_snapshot(2030,3);
 if (v->'metrics'->>'rent_reserve')::numeric<>14
 or (v->'metrics'->>'after_rent')::numeric<>56
 or (v->'receipts'->0->>'rent_reserve')::numeric<>14
 or (v->'receipts'->0->>'after_rent')::numeric<>56 then
 raise exception 'Incorrect rent allocation after void: %',v->'metrics';end if;
end$$;
insert into public.appointment_payments(appointment_id,amount,method,received_at)
 values('00000000-0000-4000-8000-000000008888',10.03,'cash','2030-03-20T12:00:00Z');
do $$declare v jsonb;begin
 v:=public.p3_financial_snapshot(2030,3);
 if (v->'metrics'->>'received_in_period')::numeric<>80.03
 or (v->'metrics'->>'rent_reserve')::numeric<>16.01
 or (v->'metrics'->>'after_rent')::numeric<>64.02 then
 raise exception 'Incorrect cents rounding or partial receipts';end if;
 v:=public.p3_financial_snapshot(2030,null);
 if (v->'metrics'->>'rent_reserve')::numeric<>16.01 then raise exception 'Annual rent incorrect';end if;
end$$;
reset role;
select 'PASS studio opening, preserved existing booking, and rent allocation';
