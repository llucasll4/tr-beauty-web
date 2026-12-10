\set ON_ERROR_STOP on
begin;
\ir ../../supabase/pending/admin_whatsapp_alerts.sql
-- Use real booking/rescheduling functions in the disposable regression database.
do $$declare
 c uuid:='00000000-0000-4000-8000-000000000001';
 other uuid:='00000000-0000-4000-8000-000000000002';
 s uuid:='00000000-0000-4000-8000-000000000060';
 a uuid; b uuid; d date; x timestamptz; y timestamptz;
begin
 if has_table_privilege('anon','public.admin_whatsapp_outbox','SELECT') or has_table_privilege('authenticated','public.admin_whatsapp_outbox','SELECT,INSERT,UPDATE,DELETE') then raise exception 'Staff queue leaked to clients';end if;
 if not has_table_privilege('service_role','public.admin_whatsapp_outbox','SELECT,UPDATE') then raise exception 'Worker queue grants missing';end if;
 select min(day::date) into d from generate_series((current_date+33)::timestamp,(current_date+40)::timestamp,interval '1 day') day where extract(dow from day)=5;
 x:=(d+time '10:00') at time zone 'America/Sao_Paulo';
 y:=(d+time '12:00') at time zone 'America/Sao_Paulo';
 perform set_config('request.jwt.claim.sub',c::text,true);
 a:=public.book_appointment(s,x);
 if (select count(*) from public.admin_whatsapp_outbox where appointment_id=a and event_type='booking_requested')<>1 then raise exception 'New request not enqueued once';end if;
 b:=public.reschedule_appointment(a,y);
 if (select count(*) from public.admin_whatsapp_outbox)<>2 or not exists(select 1 from public.admin_whatsapp_outbox where appointment_id=b and event_type='client_rescheduled' and starts_at=y and previous_starts_at=x) then raise exception 'Rescheduling not consolidated';end if;
 if exists(select 1 from public.admin_whatsapp_outbox where (appointment_id=a and event_type='client_cancelled') or (appointment_id=b and event_type='booking_requested')) then raise exception 'Duplicate reschedule alerts';end if;
 update public.appointments set status='cancelled' where id=b;
 update public.appointments set status='cancelled' where id=b;
 if (select count(*) from public.admin_whatsapp_outbox where appointment_id=b and event_type='client_cancelled')<>1 then raise exception 'Cancellation duplicate or missing';end if;
 a:=public.book_appointment(s,x);
 perform set_config('request.jwt.claim.sub',other::text,true);
 update public.appointments set status='cancelled' where id=a;
 if exists(select 1 from public.admin_whatsapp_outbox where appointment_id=a and event_type='client_cancelled') then raise exception 'Non-owner cancellation emitted';end if;
 if (select count(*) from public.admin_whatsapp_outbox)<>4 then raise exception 'Unexpected number of staff alerts';end if;
 begin
  perform set_config('request.jwt.claim.sub',c::text,true);
  a:=public.book_appointment(s,x);
  raise exception 'rollback test' using errcode='P0002';
 exception when no_data_found then null;end;
 if (select count(*) from public.admin_whatsapp_outbox)<>4 then raise exception 'Rolled-back booking left notification';end if;
end$$;
rollback;
select 'PASS admin WhatsApp queue: booking, cancellation, consolidated rescheduling, privacy and atomic rollback';
