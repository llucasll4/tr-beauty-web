-- Separate staff-only transactional WhatsApp queue. No messages are sent by SQL.
create table public.admin_whatsapp_outbox (
 id uuid primary key default gen_random_uuid(),
 appointment_id uuid not null references public.appointments(id) on delete cascade,
 event_type text not null check(event_type in ('booking_requested','client_cancelled','client_rescheduled')),
 starts_at timestamptz not null,
 previous_starts_at timestamptz,
 created_at timestamptz not null default now(),
 status text not null default 'pending' check(status in ('pending','processing','sent','failed','skipped')),
 processed_at timestamptz,
 provider_message_id text,
 last_error text,
 unique(appointment_id,event_type)
);
alter table public.admin_whatsapp_outbox enable row level security;
revoke all on public.admin_whatsapp_outbox from public,anon,authenticated;
grant select,update on public.admin_whatsapp_outbox to service_role;
create index admin_wa_pending_idx on public.admin_whatsapp_outbox(created_at) where status='pending';
create function private.enqueue_admin_whatsapp_booking() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 -- Only events initiated by the owner of the appointment, not staff changes.
 if (select auth.uid()) is distinct from NEW.client_id then return NEW; end if;
 if TG_OP='INSERT' then
   if NEW.status='pending' then
     insert into public.admin_whatsapp_outbox(appointment_id,event_type,starts_at)
     values(NEW.id,'booking_requested',NEW.starts_at) on conflict do nothing;
   end if;
 elsif OLD.status in ('pending','confirmed') and NEW.status='cancelled' then
   insert into public.admin_whatsapp_outbox(appointment_id,event_type,starts_at)
   values(NEW.id,'client_cancelled',NEW.starts_at) on conflict do nothing;
 end if;
 return NEW;
end;
$$;
revoke all on function private.enqueue_admin_whatsapp_booking() from public,anon,authenticated;
create trigger tr_admin_whatsapp_booking after insert or update of status on public.appointments
for each row execute function private.enqueue_admin_whatsapp_booking();
create function private.enqueue_admin_whatsapp_reschedule() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 if (select auth.uid()) is distinct from NEW.client_id then return NEW; end if;
 -- The cancel and new pending insertion are part of the SAME atomic reschedule
 -- transaction; workers cannot see them until commit. Replace just those two
 -- events, preserving any original request and earlier reschedules.
 delete from public.admin_whatsapp_outbox
 where status='pending' and
 ((appointment_id=NEW.old_appointment_id and event_type='client_cancelled') or
  (appointment_id=NEW.new_appointment_id and event_type='booking_requested'));
 insert into public.admin_whatsapp_outbox(appointment_id,event_type,starts_at,previous_starts_at)
 values(NEW.new_appointment_id,'client_rescheduled',NEW.new_starts_at,NEW.previous_starts_at)
 on conflict do nothing;
 return NEW;
end;
$$;
revoke all on function private.enqueue_admin_whatsapp_reschedule() from public,anon,authenticated;
create trigger tr_admin_whatsapp_reschedule after insert on public.appointment_reschedules
for each row execute function private.enqueue_admin_whatsapp_reschedule();
