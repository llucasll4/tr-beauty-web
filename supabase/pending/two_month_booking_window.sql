-- Two calendar months: opening month and following month until launch, then current and following month in Sao Paulo. Existing reservations remain untouched.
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
     or p_date > (pg_catalog.date_trunc('month', greatest((v_now at time zone 'America/Sao_Paulo')::date,date '2027-01-01')::timestamp) + interval '2 months' - interval '1 day')::date then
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
     or p_date > (pg_catalog.date_trunc('month', greatest((v_now at time zone 'America/Sao_Paulo')::date,date '2027-01-01')::timestamp) + interval '2 months' - interval '1 day')::date then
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

CREATE OR REPLACE FUNCTION private.enforce_studio_opening()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
begin
  if TG_OP='UPDATE' then
    if NEW.starts_at is not distinct from OLD.starts_at then return NEW; end if;
  end if;
  if (NEW.starts_at at time zone 'America/Sao_Paulo')::date < date '2027-01-01' then
    raise exception 'Atendimentos disponíveis a partir de 01/01/2027.' using errcode='23514';
  end if;
  if (NEW.starts_at at time zone 'America/Sao_Paulo')::date > (pg_catalog.date_trunc('month', greatest((pg_catalog.now() at time zone 'America/Sao_Paulo')::date,date '2027-01-01')::timestamp) + interval '2 months' - interval '1 day')::date then
    raise exception 'Escolha uma data nos dois meses de agenda disponíveis.' using errcode='23514';
  end if;
  return NEW;
end;
$function$;

CREATE OR REPLACE FUNCTION public.public_available_slots(p_service_id uuid, p_date date)
 RETURNS TABLE(starts_at timestamp with time zone)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_today date:=(pg_catalog.now() at time zone 'America/Sao_Paulo')::date;
  v_minute timestamptz:=pg_catalog.date_trunc('minute',pg_catalog.clock_timestamp());
begin
  if p_date is null or p_service_id is null or p_date<v_today or p_date>(pg_catalog.date_trunc('month', greatest(v_today,date '2027-01-01')::timestamp) + interval '2 months' - interval '1 day')::date then
    raise exception 'Escolha uma data nos dois meses de agenda disponíveis' using errcode='22023';
  end if;
  insert into private.public_slots_quota(id,minute_start,used) values(true,v_minute,1)
    on conflict(id) do update set
      minute_start=greatest(private.public_slots_quota.minute_start,excluded.minute_start),
      used=case when private.public_slots_quota.minute_start<excluded.minute_start then 1 else private.public_slots_quota.used+1 end
    where private.public_slots_quota.minute_start<excluded.minute_start or private.public_slots_quota.used<120;
  if not found then raise exception 'Muitas consultas. Tente novamente em instantes.' using errcode='54000';end if;
  -- Deliberate bounded public disclosure: timestamps of free slots only, fixed client lead time.
  -- Invalid/inactive services return empty rather than rolling the counter back.
  if not exists(select 1 from public.services where id=p_service_id and active and duration_minutes>0) then return;end if;
  return query select s.starts_at from private.booking_slots_core(p_service_id,p_date,false) s;
end
$function$;
