-- Optional first-party funnel. No identity, URL, appointment or free-text fields.
create table public.growth_funnel_events (
  visit_id uuid not null,
  stage text not null check(stage in ('home_view','booking_started','service_selected','auth_started','auth_completed','availability_view','slot_selected','booking_submitted')),
  created_at timestamptz not null default now(),
  primary key(visit_id,stage)
);
create index growth_funnel_created_idx on public.growth_funnel_events(created_at);
alter table public.growth_funnel_events enable row level security;
revoke all on public.growth_funnel_events from public,anon,authenticated;
grant insert(visit_id,stage) on public.growth_funnel_events to anon,authenticated;
create policy growth_funnel_insert on public.growth_funnel_events for insert to anon,authenticated with check (true);

-- A hard daily storage ceiling, independent of untrusted client identifiers.
create table private.growth_funnel_quota (
  day date primary key,
  used integer not null check(used between 0 and 5000)
);
alter table private.growth_funnel_quota enable row level security;
revoke all on private.growth_funnel_quota from public,anon,authenticated;
create function private.growth_funnel_limit() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  insert into private.growth_funnel_quota(day,used)
  values ((now() at time zone 'UTC')::date,1)
  on conflict(day) do update set used=private.growth_funnel_quota.used+1
  where private.growth_funnel_quota.used<5000;
  if not found then raise exception 'Analytics daily limit' using errcode='54000'; end if;
  return new;
end
$$;
revoke all on function private.growth_funnel_limit() from public,anon,authenticated;
create trigger growth_funnel_limit before insert on public.growth_funnel_events
for each row execute function private.growth_funnel_limit();

-- Aggregate only; explicit admin check inside privileged private function.
create function private.growth_funnel_report(p_days integer) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare result jsonb;
begin
  if auth.uid() is null or not coalesce(private.is_admin(),false) then
    raise exception 'Acesso restrito' using errcode='42501';
  end if;
  if p_days is null or p_days not in (7,30) then raise exception 'Período inválido' using errcode='22023'; end if;
  with cohort as (
    select visit_id from public.growth_funnel_events
    where stage='home_view' and created_at>=now()-make_interval(days=>p_days)
  ), steps as (
    select e.stage,count(*) as n from public.growth_funnel_events e
    join cohort c on c.visit_id=e.visit_id
    where e.created_at>=now()-make_interval(days=>p_days)
    group by e.stage
  )
  select jsonb_build_object('days',p_days,'stages',coalesce(jsonb_object_agg(stage,n),'{}'::jsonb)) into result from steps;
  return result;
end
$$;
revoke all on function private.growth_funnel_report(integer) from public,anon,authenticated;
grant execute on function private.growth_funnel_report(integer) to authenticated;
create function public.growth_funnel_summary(p_days integer default 30) returns jsonb
language sql stable security invoker set search_path='' as $$
  select private.growth_funnel_report(p_days)
$$;
revoke all on function public.growth_funnel_summary(integer) from public,anon,authenticated;
grant execute on function public.growth_funnel_summary(integer) to authenticated;

-- Retain a rolling 30 days; scheduled purge does not depend on visitor traffic.
-- pg_cron is installed in the hosted project, not in disposable CI.
do $$
begin
  if exists(select 1 from pg_extension where extname='pg_cron') then
    perform cron.schedule('tr-growth-funnel-retention','17 4 * * *',
      'delete from public.growth_funnel_events where created_at < now() - interval ''30 days''; delete from private.growth_funnel_quota where day < (now() at time zone ''UTC'')::date - 31;');
  end if;
end
$$;
