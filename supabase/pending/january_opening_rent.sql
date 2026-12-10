-- Studio opening in Brazilian local time. Preserve existing grants and booking rules.
-- Preserve existing appointments. Reject new reservations and changed start times before opening.
create function private.enforce_studio_opening() returns trigger
language plpgsql security invoker set search_path='' as $$
begin
  if TG_OP='UPDATE' then
    if NEW.starts_at is not distinct from OLD.starts_at then return NEW; end if;
  end if;
  if (NEW.starts_at at time zone 'America/Sao_Paulo')::date < date '2027-01-01' then
    raise exception 'Atendimentos disponíveis a partir de 01/01/2027.' using errcode='23514';
  end if;
  return NEW;
end;
$$;
revoke all on function private.enforce_studio_opening() from public,anon,authenticated;
create trigger a00_studio_opening_guard before insert or update of starts_at on public.appointments
for each row execute function private.enforce_studio_opening();

CREATE OR REPLACE FUNCTION private.booking_slots_core(p_service_id uuid, p_date date, p_admin boolean)
 RETURNS TABLE(starts_at timestamp with time zone)
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
declare
  v_duration integer;
  v_open time;
  v_close time;
  v_open_at timestamptz;
  v_close_at timestamptz;
  v_cursor timestamptz;
  v_gap_end timestamptz;
  v_latest_start timestamptz;
  v_buffer constant interval := interval '15 minutes';
  v_now timestamptz := pg_catalog.now();
  v_earliest timestamptz;
  v_booking record;
  v_strict_close boolean;
begin
  v_earliest := v_now + case when p_admin is true then interval '0 minutes' else interval '45 minutes' end;
  if p_date is null or p_service_id is null then
    raise exception 'Informe o serviço e a data' using errcode = '22023';
  end if;

  if p_date < date '2027-01-01' then return; end if;

  if p_date < (v_now at time zone 'America/Sao_Paulo')::date
     or p_date > (v_now at time zone 'America/Sao_Paulo')::date + 90 then
    raise exception 'Data fora do período permitido' using errcode = '22023';
  end if;

  select s.duration_minutes into v_duration
  from public.services s
  where s.id = p_service_id and s.active = true;
  if not found or v_duration is null or v_duration <= 0 then
    raise exception 'Serviço indisponível' using errcode = '22023';
  end if;

  select bh.opens_at, bh.closes_at into v_open, v_close
  from public.business_hours bh
  where bh.weekday = extract(dow from p_date)
    and bh.enabled = true;
  if not found or v_open is null or v_close is null or v_close <= v_open then
    return;
  end if;

  v_open_at := (p_date + v_open) at time zone 'America/Sao_Paulo';
  v_close_at := (p_date + v_close) at time zone 'America/Sao_Paulo';
  v_cursor := v_open_at;
  -- Terça (2) e quinta (4) exigem conclusão + 15 min até 18h.
  -- Quarta, sexta e sábado aceitam INÍCIO até o horário de fechamento (20h).
  v_strict_close := extract(dow from p_date) in (2, 4);

  for v_booking in
    select occupied.busy_start, occupied.busy_end
    from (
      select a.starts_at as busy_start, a.ends_at + v_buffer as busy_end
      from public.appointments a
      where a.status in ('pending', 'confirmed')
        and a.starts_at < v_close_at
        and a.ends_at + v_buffer > v_open_at
      union all
      select b.start_at as busy_start, b.end_at as busy_end
      from public.calendar_blocks b
      where b.start_at < v_close_at
        and b.end_at > v_open_at
    ) occupied
    order by occupied.busy_start, occupied.busy_end
  loop
    v_gap_end := least(v_booking.busy_start, v_close_at);
    v_latest_start := v_gap_end
      - pg_catalog.make_interval(mins => v_duration) - v_buffer;

    if v_cursor <= v_latest_start then
      return query
        select candidate.slot_start
        from pg_catalog.generate_series(
          v_cursor, v_latest_start, interval '15 minutes'
        ) as candidate(slot_start)
        where candidate.slot_start > v_now
          and candidate.slot_start >= v_earliest
          and candidate.slot_start <= v_now + interval '90 days'
        order by candidate.slot_start;
    end if;

    v_cursor := greatest(v_cursor, v_booking.busy_end);
    if v_cursor > v_close_at then
      return;
    end if;
  end loop;

  -- Última lacuna: nos dias estritos, o atendimento e o setup terminam
  -- até o fechamento. Nos demais, 20h é o ÚLTIMO HORÁRIO DE INÍCIO.
  v_latest_start := case when v_strict_close
    then v_close_at - pg_catalog.make_interval(mins => v_duration) - v_buffer
    else v_close_at
  end;

  if v_cursor <= v_latest_start then
    if v_strict_close then
      return query
        select candidate.slot_start
        from pg_catalog.generate_series(
          v_cursor, v_latest_start, interval '15 minutes'
        ) as candidate(slot_start)
        where candidate.slot_start > v_now
          and candidate.slot_start >= v_earliest
          and candidate.slot_start <= v_now + interval '90 days'
          and not exists (
            select 1 from public.appointments a
            where a.status in ('pending','confirmed')
              and a.starts_at < candidate.slot_start
                    + pg_catalog.make_interval(mins => v_duration) + v_buffer
              and a.ends_at + v_buffer > candidate.slot_start
          )
          and not exists (
            select 1 from public.calendar_blocks b
            where b.start_at < candidate.slot_start +
              pg_catalog.make_interval(mins => v_duration) + v_buffer
              and b.end_at > candidate.slot_start
          )
        order by candidate.slot_start;
    else
      -- Inclui o horário de fechamento explicitamente mesmo quando o
      -- início dinâmico da lacuna não está alinhado a blocos de 15 min.
      return query
        select candidates.slot_start
        from (
          select gs.slot_start
          from pg_catalog.generate_series(
            v_cursor, v_latest_start, interval '15 minutes'
          ) as gs(slot_start)
          union
          select v_close_at
        ) as candidates
        where candidates.slot_start >= v_cursor
          and candidates.slot_start <= v_close_at
          and candidates.slot_start > v_now
          and candidates.slot_start >= v_earliest
          and candidates.slot_start <= v_now + interval '90 days'
          and not exists (
            select 1 from public.appointments a
            where a.status in ('pending','confirmed')
              and a.starts_at < candidates.slot_start
                    + pg_catalog.make_interval(mins => v_duration) + v_buffer
              and a.ends_at + v_buffer > candidates.slot_start
          )
          and not exists (
            select 1 from public.calendar_blocks b
            where b.start_at < candidates.slot_start +
              pg_catalog.make_interval(mins => v_duration) + v_buffer
              and b.end_at > candidates.slot_start
          )
        order by candidates.slot_start;
    end if;
  end if;
end;
$function$;

CREATE OR REPLACE FUNCTION public.available_reschedule_slots(p_appointment_id uuid, p_date date)
 RETURNS TABLE(starts_at timestamp with time zone)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_original public.appointments%rowtype;
  v_duration integer;
  v_open time;
  v_close time;
  v_open_at timestamptz;
  v_close_at timestamptz;
  v_cursor timestamptz;
  v_gap_end timestamptz;
  v_latest_start timestamptz;
  v_buffer constant interval := interval '15 minutes';
  v_now timestamptz := pg_catalog.now();
  v_booking record;
  v_strict_close boolean;
begin
  select a.* into v_original from public.appointments a
   where a.id=p_appointment_id
     and a.client_id=(select auth.uid())
     and a.status in ('pending','confirmed')
     and a.starts_at > pg_catalog.now()+interval '24 hours';
  if not found then
    raise exception 'Esta reserva não permite reagendamento online (mínimo 24h)'
      using errcode='42501';
  end if;
  if (select auth.uid()) is null then
    raise exception 'Faça login para consultar horários' using errcode = '42501';
  end if;
  if p_date is null or v_original.service_id is null then
    raise exception 'Informe o serviço e a data' using errcode = '22023';
  end if;

  if p_date < date '2027-01-01' then return; end if;

  if p_date < (v_now at time zone 'America/Sao_Paulo')::date
     or p_date > (v_now at time zone 'America/Sao_Paulo')::date + 90 then
    raise exception 'Data fora do período permitido' using errcode = '22023';
  end if;

  select s.duration_minutes into v_duration
  from public.services s
  where s.id = v_original.service_id and s.active = true;
  if not found or v_duration is null or v_duration <= 0 then
    raise exception 'Serviço indisponível' using errcode = '22023';
  end if;

  select bh.opens_at, bh.closes_at into v_open, v_close
  from public.business_hours bh
  where bh.weekday = extract(dow from p_date)
    and bh.enabled = true;
  if not found or v_open is null or v_close is null or v_close <= v_open then
    return;
  end if;

  v_open_at := (p_date + v_open) at time zone 'America/Sao_Paulo';
  v_close_at := (p_date + v_close) at time zone 'America/Sao_Paulo';
  v_cursor := v_open_at;
  -- Terça (2) e quinta (4) exigem conclusão + 15 min até 18h.
  -- Quarta, sexta e sábado aceitam INÍCIO até o horário de fechamento (20h).
  v_strict_close := extract(dow from p_date) in (2, 4);

  for v_booking in
    select occupied.busy_start, occupied.busy_end
    from (
      select a.starts_at as busy_start, a.ends_at + v_buffer as busy_end
      from public.appointments a
      where a.id <> p_appointment_id and a.status in ('pending', 'confirmed')
        and a.starts_at < v_close_at
        and a.ends_at + v_buffer > v_open_at
      union all
      select b.start_at as busy_start, b.end_at as busy_end
      from public.calendar_blocks b
      where b.start_at < v_close_at
        and b.end_at > v_open_at
    ) occupied
    order by occupied.busy_start, occupied.busy_end
  loop
    v_gap_end := least(v_booking.busy_start, v_close_at);
    v_latest_start := v_gap_end
      - pg_catalog.make_interval(mins => v_duration) - v_buffer;

    if v_cursor <= v_latest_start then
      return query
        select candidate.slot_start
        from pg_catalog.generate_series(
          v_cursor, v_latest_start, interval '15 minutes'
        ) as candidate(slot_start)
        where candidate.slot_start > v_now + interval '24 hours'
          and candidate.slot_start <= v_now + interval '90 days'
          and candidate.slot_start <> v_original.starts_at
        order by candidate.slot_start;
    end if;

    v_cursor := greatest(v_cursor, v_booking.busy_end);
    if v_cursor > v_close_at then
      return;
    end if;
  end loop;

  -- Última lacuna: nos dias estritos, o atendimento e o setup terminam
  -- até o fechamento. Nos demais, 20h é o ÚLTIMO HORÁRIO DE INÍCIO.
  v_latest_start := case when v_strict_close
    then v_close_at - pg_catalog.make_interval(mins => v_duration) - v_buffer
    else v_close_at
  end;

  if v_cursor <= v_latest_start then
    if v_strict_close then
      return query
        select candidate.slot_start
        from pg_catalog.generate_series(
          v_cursor, v_latest_start, interval '15 minutes'
        ) as candidate(slot_start)
        where candidate.slot_start > v_now + interval '24 hours'
          and candidate.slot_start <= v_now + interval '90 days'
          and candidate.slot_start <> v_original.starts_at
          and not exists (
            select 1 from public.appointments a
            where a.id <> p_appointment_id and a.status in ('pending','confirmed')
              and a.starts_at < candidate.slot_start
                    + pg_catalog.make_interval(mins => v_duration) + v_buffer
              and a.ends_at + v_buffer > candidate.slot_start
          )
          and not exists (
            select 1 from public.calendar_blocks b
            where b.start_at < candidate.slot_start +
              pg_catalog.make_interval(mins => v_duration) + v_buffer
              and b.end_at > candidate.slot_start
          )
        order by candidate.slot_start;
    else
      -- Inclui o horário de fechamento explicitamente mesmo quando o
      -- início dinâmico da lacuna não está alinhado a blocos de 15 min.
      return query
        select candidates.slot_start
        from (
          select gs.slot_start
          from pg_catalog.generate_series(
            v_cursor, v_latest_start, interval '15 minutes'
          ) as gs(slot_start)
          union
          select v_close_at
        ) as candidates
        where candidates.slot_start >= v_cursor
          and candidates.slot_start <= v_close_at
          and candidates.slot_start > v_now + interval '24 hours'
          and candidates.slot_start <= v_now + interval '90 days'
          and candidates.slot_start <> v_original.starts_at
          and not exists (
            select 1 from public.appointments a
            where a.id <> p_appointment_id and a.status in ('pending','confirmed')
              and a.starts_at < candidates.slot_start
                    + pg_catalog.make_interval(mins => v_duration) + v_buffer
              and a.ends_at + v_buffer > candidates.slot_start
          )
          and not exists (
            select 1 from public.calendar_blocks b
            where b.start_at < candidates.slot_start +
              pg_catalog.make_interval(mins => v_duration) + v_buffer
              and b.end_at > candidates.slot_start
          )
        order by candidates.slot_start;
    end if;
  end if;
end;
$function$;

-- Rent allocation on non-voided registered receipts; no charge or transfer.
CREATE OR REPLACE FUNCTION public.p3_financial_snapshot(p_year integer, p_month integer DEFAULT NULL::integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
declare
  v_start timestamptz;
  v_end timestamptz;
  v_metrics jsonb;
  v_appointments jsonb;
  v_receipts jsonb;
begin
  if (select private.is_admin()) is not true then
    raise exception 'Acesso restrito a administradora' using errcode='42501';
  end if;
  if p_year is null or p_year < 2000 or p_year > 2099
     or (p_month is not null and (p_month < 1 or p_month > 12)) then
    raise exception 'Periodo invalido' using errcode='22023';
  end if;
  v_start := pg_catalog.make_timestamptz(
    p_year,coalesce(p_month,1),1,0,0,0,'America/Sao_Paulo');
  v_end := case when p_month is null or p_month=12 then
    pg_catalog.make_timestamptz(p_year+1,1,1,0,0,0,'America/Sao_Paulo')
    else pg_catalog.make_timestamptz(
      p_year,p_month+1,1,0,0,0,'America/Sao_Paulo') end;

  with completed as (
    select a.price_at_booking as expected,
      coalesce((select sum(p.amount) from public.appointment_payments p
        where p.appointment_id=a.id and p.voided_at is null),0) as registered
    from public.appointments a
    where a.status='completed' and a.starts_at>=v_start and a.starts_at<v_end
  )
  select pg_catalog.jsonb_build_object(
    'estimated_completed',coalesce(sum(expected),0),
    'registered_for_services',coalesce(sum(registered),0),
    'unrecorded',coalesce(sum(greatest(expected-registered,0)),0),
    'completed_count',count(*),
    'received_in_period',(
      select coalesce(sum(p.amount),0) from public.appointment_payments p
       where p.voided_at is null and p.received_at>=v_start and p.received_at<v_end
    ),
    'rent_reserve',(
      select coalesce(sum(round(p.amount * 0.20,2)),0) from public.appointment_payments p
       where p.voided_at is null and p.received_at>=v_start and p.received_at<v_end
    ),
    'after_rent',(
      select coalesce(sum(p.amount-round(p.amount * 0.20,2)),0) from public.appointment_payments p
       where p.voided_at is null and p.received_at>=v_start and p.received_at<v_end
    )
  ) into v_metrics from completed;

  select coalesce(pg_catalog.jsonb_agg(
      pg_catalog.jsonb_build_object(
        'id',items.id,'starts_at',items.starts_at,
        'client',items.client,'service',items.service,
        'price',items.price,'registered',items.registered,
        'remaining',greatest(items.price-items.registered,0)
      ) order by items.starts_at desc,items.id
    ),'[]'::jsonb) into v_appointments
    from (
      select a.id,a.starts_at,coalesce(pr.full_name,'Cliente') as client,
             coalesce(s.name,'Servico') as service,
             a.price_at_booking as price,
             coalesce((select sum(p.amount)
                 from public.appointment_payments p
                 where p.appointment_id=a.id and p.voided_at is null),0) as registered
      from public.appointments a
      left join public.profiles pr on pr.id=a.client_id
      left join public.services s on s.id=a.service_id
      where a.status='completed' and a.price_at_booking>0
        and a.starts_at>=v_start and a.starts_at<v_end
      order by a.starts_at desc,a.id
      limit 60
    ) items;

  select coalesce(pg_catalog.jsonb_agg(
      pg_catalog.jsonb_build_object(
        'id',items.id,'appointment_id',items.appointment_id,
        'received_at',items.received_at,'amount',items.amount,
        'rent_reserve',round(items.amount*0.20,2),'after_rent',items.amount-round(items.amount*0.20,2),
        'method',items.method,'client',items.client,'service',items.service
      ) order by items.received_at desc,items.id
    ),'[]'::jsonb) into v_receipts
    from (
      select p.id,p.appointment_id,p.received_at,p.amount,p.method,
             coalesce(pr.full_name,'Cliente') as client,
             coalesce(s.name,'Servico') as service
      from public.appointment_payments p
      join public.appointments a on a.id=p.appointment_id
      left join public.profiles pr on pr.id=a.client_id
      left join public.services s on s.id=a.service_id
      where p.voided_at is null and p.received_at>=v_start and p.received_at<v_end
      order by p.received_at desc,p.id
      limit 40
    ) items;

  return pg_catalog.jsonb_build_object(
    'year',p_year,'month',p_month,'timezone','America/Sao_Paulo',
    'metrics',v_metrics,'appointments',v_appointments,'receipts',v_receipts,
    'appointments_limit',60,'receipts_limit',40
  );
end;
$function$;
