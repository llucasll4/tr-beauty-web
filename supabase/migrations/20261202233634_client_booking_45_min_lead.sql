-- Minimum lead time for self-service bookings only; 24-hour rescheduling unchanged.
CREATE OR REPLACE FUNCTION public.available_slots(p_service_id uuid, p_date date)
 RETURNS TABLE(starts_at timestamp with time zone)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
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
  if (select auth.uid()) is null then
    raise exception 'Faça login para consultar horários' using errcode = '42501';
  end if;
  -- Manual admin bookings keep their existing rule; clients require 45 minutes.
  v_earliest := v_now + case when exists (select 1 from public.profiles where id=(select auth.uid()) and role='admin') then interval '0 minutes' else interval '45 minutes' end;
  if p_date is null or p_service_id is null then
    raise exception 'Informe o serviço e a data' using errcode = '22023';
  end if;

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

CREATE OR REPLACE FUNCTION public.book_appointment(p_service_id uuid, p_starts_at timestamp with time zone)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_client uuid;
  v_service public.services%rowtype;
  v_local_start timestamp;
  v_local_setup_end timestamp;
  v_strict_close boolean;
  v_open time;
  v_close time;
  v_id uuid;
begin
  v_client := (select auth.uid());
  if v_client is null then
    raise exception 'Faça login para agendar' using errcode = '42501';
  end if;
  if p_service_id is null or p_starts_at is null then
    raise exception 'Serviço e horário são obrigatórios' using errcode = '22023';
  end if;
  if p_starts_at < pg_catalog.now() + interval '45 minutes' then
    raise exception 'Agende com pelo menos 45 minutos de antecedência.' using errcode = '22023';
  end if;

  if p_starts_at <= pg_catalog.now()
     or p_starts_at > pg_catalog.now() + interval '90 days' then
    raise exception 'Escolha um horário futuro nos próximos 90 dias' using errcode = '22023';
  end if;

  select * into v_service
  from public.services
  where id = p_service_id and active = true;
  if not found or v_service.duration_minutes <= 0 then
    raise exception 'Serviço indisponível' using errcode = '22023';
  end if;

  v_local_start := p_starts_at at time zone 'America/Sao_Paulo';
  v_local_setup_end := (
    p_starts_at + pg_catalog.make_interval(mins => v_service.duration_minutes + 15)
  ) at time zone 'America/Sao_Paulo';

  select bh.opens_at, bh.closes_at into v_open, v_close
  from public.business_hours bh
  where bh.weekday = extract(dow from v_local_start)
    and bh.enabled = true;
  if not found then
    raise exception 'Estúdio fechado na data escolhida' using errcode = '22023';
  end if;
  v_strict_close := extract(dow from v_local_start) in (2, 4);

  if v_local_start::time < v_open
     or v_local_start::time > v_close
     or (v_strict_close and (
           v_local_setup_end::date <> v_local_start::date
           or v_local_setup_end::time > v_close
        )) then
    raise exception 'Horário fora do expediente. Terça e quinta encerram às 18h; nos demais dias o último início é às 20h.' using errcode = '22023';
  end if;

  -- Validação final do slot: rejeita horários arbitrários fora das lacunas.
  if not exists (
    select 1 from public.available_slots(
      p_service_id, v_local_start::date
    ) slot
    where slot.starts_at = p_starts_at
  ) then
    raise exception 'Horário indisponível. Atualize a agenda e tente novamente.' using errcode = '22023';
  end if;

  insert into public.appointments (
    client_id, service_id, starts_at, ends_at, price_at_booking, status
  )
  values (
    v_client, p_service_id, p_starts_at,
    p_starts_at + pg_catalog.make_interval(mins => v_service.duration_minutes),
    v_service.price, 'pending'
  )
  returning id into v_id;
  return v_id;
exception
  when exclusion_violation then
    raise exception 'Este horário acabou de ser reservado. Escolha outro.'
      using errcode = '23P01';
end;
$function$;

CREATE OR REPLACE FUNCTION private.waitlist_invitation()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
 declare v_name text;
 begin
   if not private.is_admin() then raise exception 'Acesso restrito' using errcode='42501'; end if;
   if old.invited_at is not null or new.invited_at is null then
      raise exception 'Convite já registrado ou inválido' using errcode='22023';
   end if;
   if not exists(select 1 from public.available_slots(old.service_id,old.desired_date) s where s.starts_at >= pg_catalog.now()+interval '45 minutes') then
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
 $function$;
