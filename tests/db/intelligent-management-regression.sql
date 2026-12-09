\set ON_ERROR_STOP on
-- Disposable database only. No production clients, bookings or messages.
create schema auth;
create schema private;
create function auth.uid() returns uuid language sql stable as $$
 select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid
$$;
grant usage on schema auth,private to authenticated;
create table public.profiles(id uuid primary key,role text not null);
insert into public.profiles values
 ('00000000-0000-4000-8000-000000000001','client'),
 ('00000000-0000-4000-8000-000000000002','client'),
 ('00000000-0000-4000-8000-000000000003','admin');
create function private.is_admin() returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.profiles where id=auth.uid() and role='admin')
$$;
create table public.services(id uuid primary key,name text not null,active boolean not null);
insert into public.services values ('00000000-0000-4000-8000-000000000010','Serviço fictício',true);
create table public.business_hours(weekday int primary key,enabled boolean);
insert into public.business_hours select d,true from generate_series(0,6)d;
create table public.appointments(id uuid primary key,client_id uuid references public.profiles(id),status text,ends_at timestamptz);
insert into public.appointments values
 ('00000000-0000-4000-8000-000000000011','00000000-0000-4000-8000-000000000001','completed',now()-interval '1 day'),
 ('00000000-0000-4000-8000-000000000012','00000000-0000-4000-8000-000000000002','completed',now()-interval '1 day'),
 ('00000000-0000-4000-8000-000000000013','00000000-0000-4000-8000-000000000001','cancelled',now()-interval '1 day'),
 ('00000000-0000-4000-8000-000000000014','00000000-0000-4000-8000-000000000001','completed',now()+interval '1 day');
grant select on public.appointments,public.business_hours,public.services to authenticated;
alter table public.appointments enable row level security;
create policy fixture_appointments_read on public.appointments for select to authenticated using(client_id=auth.uid() or private.is_admin());
create table public.client_care_preferences(user_id uuid primary key,app_alerts_enabled boolean);
insert into public.client_care_preferences values ('00000000-0000-4000-8000-000000000002',false);
create table public.notifications(id uuid default gen_random_uuid(),profile_id uuid not null,type text not null,title text,body text,
 constraint notifications_type_check check(type in ('booking_requested','booking_confirmed','booking_cancelled','reminder_24h')));
-- The actual availability implementation is exercised in the existing booking regression.
-- Here the stub makes availability changes deterministic for the invitation trigger.
create table public.fixture_availability(open boolean not null);
insert into public.fixture_availability values(false);
create function public.available_slots(p_service_id uuid,p_date date) returns table(starts_at timestamptz)
 language sql stable security definer set search_path='' as $$
 select (p_date+time '15:00') at time zone 'America/Sao_Paulo' from public.fixture_availability where open
$$;
\ir ../../supabase/migrations/20261202230634_phase5_intelligent_management.sql
do $$begin
 if has_table_privilege('anon','public.appointment_reviews','SELECT') or has_table_privilege('anon','public.appointment_waitlist','SELECT') then raise exception 'anonymous access';end if;
 if has_column_privilege('authenticated','public.appointment_waitlist','client_id','UPDATE') or has_function_privilege('authenticated','private.waitlist_invitation()','EXECUTE') then raise exception 'unexpected privileges';end if;
end$$;
set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',false);
insert into public.appointment_reviews(appointment_id,rating,comment) values ('00000000-0000-4000-8000-000000000011',5,'Teste');
do $$declare target uuid;begin
 foreach target in array array['00000000-0000-4000-8000-000000000012'::uuid,'00000000-0000-4000-8000-000000000013'::uuid,'00000000-0000-4000-8000-000000000014'::uuid] loop
  begin
   insert into public.appointment_reviews(appointment_id,rating) values(target,4);
   raise exception 'unverified review allowed';
  exception when insufficient_privilege then null;end;
 end loop;
 begin
  insert into public.appointment_reviews(appointment_id,rating) values('00000000-0000-4000-8000-000000000011',4);
  raise exception 'duplicate review';
 exception when unique_violation then null;end;
end$$;
insert into public.appointment_waitlist(service_id,desired_date) values('00000000-0000-4000-8000-000000000010',(now() at time zone 'America/Sao_Paulo')::date+1);
do $$begin
 update public.appointment_waitlist set invited_at=now();
 if exists(select 1 from public.appointment_waitlist where invited_at is not null) then raise exception 'client invited themselves';end if;
end$$;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000002',false);
do $$begin
 if exists(select 1 from public.appointment_reviews) or exists(select 1 from public.appointment_waitlist) then raise exception 'cross account disclosure';end if;
end$$;
insert into public.appointment_waitlist(service_id,desired_date) values('00000000-0000-4000-8000-000000000010',(now() at time zone 'America/Sao_Paulo')::date+1);
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000003',false);
do $$begin
 if (select count(*) from public.appointment_waitlist)<>2 or (select count(*) from public.appointment_reviews)<>1 then raise exception 'admin cannot read';end if;
 begin
  update public.appointment_waitlist set invited_at=now();
  raise exception 'invitation without availability';
 exception when invalid_parameter_value then null;end;
end$$;
reset role;
update public.fixture_availability set open=true;
set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',false);
do $$begin
 begin
  insert into public.appointment_waitlist(service_id,desired_date) values('00000000-0000-4000-8000-000000000010',(now() at time zone 'America/Sao_Paulo')::date+2);
  raise exception 'joined when slots available';
 exception when insufficient_privilege then null;end;
end$$;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000003',false);
update public.appointment_waitlist set invited_at=now() where invited_at is null;
do $$begin
 begin
  update public.appointment_waitlist set invited_at=now();
  raise exception 'duplicate invitation';
 exception when invalid_parameter_value then null;end;
end$$;
reset role;
do $$begin
 if (select count(*) from public.notifications where type='waitlist_opening')<>1 then raise exception 'notification count or preference invalid';end if;
 if not exists(select 1 from public.notifications where profile_id='00000000-0000-4000-8000-000000000001') then raise exception 'wrong recipient';end if;
 if (select count(*) from public.appointments)<>4 then raise exception 'waitlist created a booking';end if;
end$$;

-- Publication consent regression: old reviews remain private; only own explicit opt-in + admin approval publishes.
\ir ../../supabase/migrations/20261209131808_public_review_publication.sql
set role anon;
do $$begin
 if exists(select 1 from public.studio_testimonials) then raise exception 'old review published'; end if;
 if has_table_privilege('anon','public.review_publication_requests','SELECT') then raise exception 'consent records exposed'; end if;
 if has_table_privilege('anon','public.appointment_reviews','SELECT') then raise exception 'private reviews exposed'; end if;
end$$;
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000002',false);
do $$begin
 begin
  insert into public.review_publication_requests(appointment_id) values('00000000-0000-4000-8000-000000000011');
  raise exception 'consent on another customer review allowed';
 exception when insufficient_privilege then null;end;
end$$;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',false);
insert into public.review_publication_requests(appointment_id) values('00000000-0000-4000-8000-000000000011');
do $$begin
 update public.review_publication_requests set approved=true;
 if exists(select 1 from public.studio_testimonials) then raise exception 'customer self-approved';end if;
end$$;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000003',false);
update public.review_publication_requests set approved=true;
reset role;
set role anon;
do $$begin
 if (select count(*) from public.studio_testimonials where quote='Teste' and rating=5)<>1 then raise exception 'approved testimonial missing'; end if;
end$$;
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',false);
delete from public.review_publication_requests where appointment_id='00000000-0000-4000-8000-000000000011';
reset role;
set role anon;
do $$begin if exists(select 1 from public.studio_testimonials) then raise exception 'withdrawn review still public';end if;end$$;
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',false);
insert into public.review_publication_requests(appointment_id) values('00000000-0000-4000-8000-000000000011');
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000003',false);
update public.review_publication_requests set approved=true;
update public.review_publication_requests set approved=false;
do $$begin if exists(select 1 from public.studio_testimonials) then raise exception 'unpublished review still public';end if;end$$;
update public.review_publication_requests set approved=true;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',false);
delete from public.appointment_reviews where appointment_id='00000000-0000-4000-8000-000000000011';
reset role;
do $$begin
 if exists(select 1 from public.studio_testimonials) or exists(select 1 from public.review_publication_requests) then raise exception 'deleted review retained';end if;
end$$;
