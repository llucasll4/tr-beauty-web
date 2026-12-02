-- Additive: verified private reviews and opt-in waiting list.
create table public.appointment_reviews (
 appointment_id uuid primary key references public.appointments(id) on delete cascade,
 client_id uuid not null default auth.uid() references public.profiles(id) on delete cascade,
 rating smallint not null check(rating between 1 and 5),
 comment text not null default '' check(char_length(comment)<=500),
 created_at timestamptz not null default now()
);
create index appointment_reviews_client_idx on public.appointment_reviews(client_id);
create index appointment_reviews_recent_idx on public.appointment_reviews(created_at desc);
alter table public.appointment_reviews enable row level security;
revoke all on public.appointment_reviews from public,anon,authenticated;
grant select,delete on public.appointment_reviews to authenticated;
grant insert(appointment_id,rating,comment) on public.appointment_reviews to authenticated;
grant all on public.appointment_reviews to service_role;
create policy reviews_read_own_or_admin on public.appointment_reviews for select to authenticated
 using(client_id=(select auth.uid()) or (select private.is_admin()));
create policy reviews_verified_insert on public.appointment_reviews for insert to authenticated
 with check(client_id=(select auth.uid()) and exists(
 select 1 from public.appointments a where a.id=appointment_id
 and a.client_id=(select auth.uid()) and a.status='completed' and a.ends_at<=now()));
create policy reviews_delete_own on public.appointment_reviews for delete to authenticated
 using(client_id=(select auth.uid()));

create table public.appointment_waitlist (
 id uuid primary key default gen_random_uuid(),
 client_id uuid not null default auth.uid() references public.profiles(id) on delete cascade,
 service_id uuid not null references public.services(id) on delete cascade,
 desired_date date not null,
 created_at timestamptz not null default now(),
 invited_at timestamptz,
 unique(client_id,service_id,desired_date)
);
create index appointment_waitlist_date_idx on public.appointment_waitlist(desired_date,created_at);
alter table public.appointment_waitlist enable row level security;
revoke all on public.appointment_waitlist from public,anon,authenticated;
grant select,delete on public.appointment_waitlist to authenticated;
grant insert(service_id,desired_date) on public.appointment_waitlist to authenticated;
grant update(invited_at) on public.appointment_waitlist to authenticated;
grant all on public.appointment_waitlist to service_role;
create policy waitlist_read_own_or_admin on public.appointment_waitlist for select to authenticated
 using(client_id=(select auth.uid()) or (select private.is_admin()));
create policy waitlist_join_own on public.appointment_waitlist for insert to authenticated
 with check(client_id=(select auth.uid()) and invited_at is null
 and desired_date between (now() at time zone 'America/Sao_Paulo')::date and (now() at time zone 'America/Sao_Paulo')::date+90
 and exists(select 1 from public.services s where s.id=service_id and s.active)
 and exists(select 1 from public.business_hours b where b.weekday=extract(dow from desired_date) and b.enabled)
 and not exists(select 1 from public.available_slots(service_id,desired_date)));
create policy waitlist_leave_own on public.appointment_waitlist for delete to authenticated
 using(client_id=(select auth.uid()));
create policy waitlist_invite_admin on public.appointment_waitlist for update to authenticated
 using((select private.is_admin())) with check((select private.is_admin()));

alter table public.notifications drop constraint notifications_type_check,
 add constraint notifications_type_check check(type in ('booking_requested','booking_confirmed','booking_cancelled','reminder_24h','waitlist_opening'));

-- One admin-approved in-app invitation per entry; no booking is created or held.
create function private.waitlist_invitation() returns trigger
 language plpgsql security definer set search_path='' as $$
 declare v_name text;
 begin
   if not private.is_admin() then raise exception 'Acesso restrito' using errcode='42501'; end if;
   if old.invited_at is not null or new.invited_at is null then
      raise exception 'Convite já registrado ou inválido' using errcode='22023';
   end if;
   if not exists(select 1 from public.available_slots(old.service_id,old.desired_date)) then
      raise exception 'Não há horário disponível nesta data' using errcode='22023';
   end if;
   new.invited_at:=pg_catalog.now();
   select name into v_name from public.services where id=old.service_id;
   if not exists(select 1 from public.client_care_preferences where user_id=old.client_id and app_alerts_enabled=false) then
     insert into public.notifications(profile_id,type,title,body)
     values(old.client_id,'waitlist_opening','Uma oportunidade na agenda!',
      'Há uma possibilidade de horário para '||v_name||' em '||pg_catalog.to_char(old.desired_date,'DD/MM/YYYY')||'. Consulte os horários e solicite sua reserva. O horário não está reservado.');
   end if;
   return new;
 end
 $$;
revoke all on function private.waitlist_invitation() from public,anon,authenticated;
create trigger waitlist_invitation_before_update before update of invited_at on public.appointment_waitlist
 for each row execute function private.waitlist_invitation();
