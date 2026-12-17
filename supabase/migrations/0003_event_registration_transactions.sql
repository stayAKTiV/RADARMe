-- RADARMe Phase Three foundation
-- Migration: 0003_event_registration_transactions
-- Scope: server-only transactional functions for event registration,
-- cancellation and capacity-safe event updates.
--
-- These functions are the ONLY supported way to change registration state.
-- They run with the caller's privileges (security invoker) and are intended to
-- be called by the server repository using the service-role key or a direct
-- server connection. No browser role is granted execute, and no RLS policy is
-- added: browser access stays blocked until a separately reviewed policy
-- change. No seed data is inserted.

-- ---------------------------------------------------------------------------
-- register_for_event
-- ---------------------------------------------------------------------------
-- Locks the event row, verifies publication and the registration window,
-- rejects an active duplicate, enforces capacity, inserts the registration and
-- returns the committed count — all in one transaction. A concurrent caller
-- blocks on the row lock and then sees the committed count, so capacity can
-- never be oversold.
create or replace function public.register_for_event(
  p_event_id uuid,
  p_user_id uuid,
  p_now timestamptz default timezone('utc', now())
)
returns jsonb
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_event public.events%rowtype;
  v_count integer;
  v_registration public.event_registrations%rowtype;
  v_reference text;
begin
  if p_event_id is null or p_user_id is null then
    return jsonb_build_object('ok', false, 'reason', 'invalid-input');
  end if;

  -- Serialise all registration decisions for this event.
  select * into v_event
  from public.events
  where id = p_event_id
  for update;

  if not found then
    return jsonb_build_object('ok', false, 'reason', 'not-found');
  end if;

  if v_event.status <> 'published' then
    return jsonb_build_object('ok', false, 'reason', 'not-open');
  end if;

  if v_event.registration_opens_at is not null and p_now < v_event.registration_opens_at then
    return jsonb_build_object('ok', false, 'reason', 'not-open');
  end if;

  if v_event.registration_closes_at is not null and p_now > v_event.registration_closes_at then
    return jsonb_build_object('ok', false, 'reason', 'closed');
  end if;

  if p_now > v_event.ends_at then
    return jsonb_build_object('ok', false, 'reason', 'closed');
  end if;

  if exists (
    select 1 from public.event_registrations r
    where r.event_id = p_event_id
      and r.user_id = p_user_id
      and r.status = 'registered'
  ) then
    return jsonb_build_object('ok', false, 'reason', 'already-registered');
  end if;

  select count(*) into v_count
  from public.event_registrations r
  where r.event_id = p_event_id
    and r.status = 'registered';

  if v_count >= v_event.capacity then
    return jsonb_build_object('ok', false, 'reason', 'capacity-full');
  end if;

  v_reference := 'RADAR-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 12));

  insert into public.event_registrations (
    event_id, user_id, reference, status, created_at, updated_at, cancelled_at
  ) values (
    p_event_id, p_user_id, v_reference, 'registered',
    timezone('utc', p_now), timezone('utc', p_now), null
  )
  returning * into v_registration;

  v_count := v_count + 1;

  return jsonb_build_object(
    'ok', true,
    'registration', jsonb_build_object(
      'id', v_registration.id,
      'eventId', v_registration.event_id,
      'userId', v_registration.user_id,
      'reference', v_registration.reference,
      'status', v_registration.status,
      'createdAt', (extract(epoch from v_registration.created_at) * 1000)::bigint,
      'cancelledAt', null
    ),
    'registeredCount', v_count,
    'capacity', v_event.capacity,
    'remaining', greatest(v_event.capacity - v_count, 0)
  );
exception
  when unique_violation then
    -- The partial unique index is the last line of defence against a race.
    return jsonb_build_object('ok', false, 'reason', 'already-registered');
end;
$$;

-- ---------------------------------------------------------------------------
-- cancel_event_registration
-- ---------------------------------------------------------------------------
-- Cancels the caller's active registration and returns the committed count.
create or replace function public.cancel_event_registration(
  p_event_id uuid,
  p_user_id uuid,
  p_now timestamptz default timezone('utc', now())
)
returns jsonb
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_event public.events%rowtype;
  v_registration public.event_registrations%rowtype;
  v_count integer;
begin
  if p_event_id is null or p_user_id is null then
    return jsonb_build_object('ok', false, 'reason', 'invalid-input');
  end if;

  select * into v_event
  from public.events
  where id = p_event_id
  for update;

  if not found then
    return jsonb_build_object('ok', false, 'reason', 'not-found');
  end if;

  update public.event_registrations
  set status = 'cancelled',
      cancelled_at = timezone('utc', p_now),
      updated_at = timezone('utc', p_now)
  where event_id = p_event_id
    and user_id = p_user_id
    and status = 'registered'
  returning * into v_registration;

  if not found then
    return jsonb_build_object('ok', false, 'reason', 'not-registered');
  end if;

  select count(*) into v_count
  from public.event_registrations r
  where r.event_id = p_event_id
    and r.status = 'registered';

  return jsonb_build_object(
    'ok', true,
    'registration', jsonb_build_object(
      'id', v_registration.id,
      'eventId', v_registration.event_id,
      'userId', v_registration.user_id,
      'reference', v_registration.reference,
      'status', v_registration.status,
      'createdAt', (extract(epoch from v_registration.created_at) * 1000)::bigint,
      'cancelledAt', (extract(epoch from v_registration.cancelled_at) * 1000)::bigint
    ),
    'registeredCount', v_count,
    'capacity', v_event.capacity,
    'remaining', greatest(v_event.capacity - v_count, 0)
  );
end;
$$;

-- ---------------------------------------------------------------------------
-- update_event_guarded
-- ---------------------------------------------------------------------------
-- Applies a partial update under the event row lock, re-checks ownership and
-- the cross-field invariants, and refuses a capacity below the active count.
-- p_patch uses the snake_case column names; only known keys are applied.
create or replace function public.update_event_guarded(
  p_event_id uuid,
  p_actor_id uuid,
  p_is_admin boolean,
  p_patch jsonb
)
returns jsonb
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_event public.events%rowtype;
  v_count integer;
  v_next public.events%rowtype;
begin
  if p_event_id is null or p_actor_id is null or p_patch is null then
    return jsonb_build_object('ok', false, 'reason', 'invalid-input');
  end if;

  select * into v_event
  from public.events
  where id = p_event_id
  for update;

  if not found then
    return jsonb_build_object('ok', false, 'reason', 'not-found');
  end if;

  if not p_is_admin and (v_event.created_by is null or v_event.created_by <> p_actor_id) then
    return jsonb_build_object('ok', false, 'reason', 'forbidden');
  end if;

  select count(*) into v_count
  from public.event_registrations r
  where r.event_id = p_event_id
    and r.status = 'registered';

  v_next := v_event;
  v_next.title := coalesce(p_patch->>'title', v_event.title);
  v_next.slug := coalesce(p_patch->>'slug', v_event.slug);
  v_next.description := coalesce(p_patch->>'description', v_event.description);
  v_next.starts_at := coalesce((p_patch->>'starts_at')::timestamptz, v_event.starts_at);
  v_next.ends_at := coalesce((p_patch->>'ends_at')::timestamptz, v_event.ends_at);
  v_next.timezone := coalesce(p_patch->>'timezone', v_event.timezone);
  if p_patch ? 'venue_name' then
    v_next.venue_name := nullif(p_patch->>'venue_name', '');
  end if;
  if p_patch ? 'venue_address' then
    v_next.venue_address := nullif(p_patch->>'venue_address', '');
  end if;
  if p_patch ? 'online_url' then
    v_next.online_url := nullif(p_patch->>'online_url', '');
  end if;
  v_next.capacity := coalesce((p_patch->>'capacity')::integer, v_event.capacity);
  if p_patch ? 'registration_opens_at' then
    v_next.registration_opens_at := nullif(p_patch->>'registration_opens_at', '')::timestamptz;
  end if;
  if p_patch ? 'registration_closes_at' then
    v_next.registration_closes_at := nullif(p_patch->>'registration_closes_at', '')::timestamptz;
  end if;
  v_next.status := coalesce(p_patch->>'status', v_event.status);

  if v_next.ends_at <= v_next.starts_at then
    return jsonb_build_object('ok', false, 'reason', 'invalid-input', 'field', 'endsAt');
  end if;
  if v_next.venue_name is null and v_next.online_url is null then
    return jsonb_build_object('ok', false, 'reason', 'invalid-input', 'field', 'venueName');
  end if;
  if v_next.registration_opens_at is not null
     and v_next.registration_closes_at is not null
     and v_next.registration_closes_at <= v_next.registration_opens_at then
    return jsonb_build_object('ok', false, 'reason', 'invalid-input', 'field', 'registrationClosesAt');
  end if;
  if v_next.capacity < v_count then
    return jsonb_build_object('ok', false, 'reason', 'invalid-input', 'field', 'capacity');
  end if;

  update public.events
  set title = v_next.title,
      slug = v_next.slug,
      description = v_next.description,
      starts_at = v_next.starts_at,
      ends_at = v_next.ends_at,
      timezone = v_next.timezone,
      venue_name = v_next.venue_name,
      venue_address = v_next.venue_address,
      online_url = v_next.online_url,
      capacity = v_next.capacity,
      registration_opens_at = v_next.registration_opens_at,
      registration_closes_at = v_next.registration_closes_at,
      status = v_next.status,
      updated_at = timezone('utc', now())
  where id = p_event_id
  returning * into v_next;

  return jsonb_build_object(
    'ok', true,
    'event', jsonb_build_object(
      'id', v_next.id,
      'slug', v_next.slug,
      'title', v_next.title,
      'description', v_next.description,
      'startsAt', (extract(epoch from v_next.starts_at) * 1000)::bigint,
      'endsAt', (extract(epoch from v_next.ends_at) * 1000)::bigint,
      'timezone', v_next.timezone,
      'venueName', v_next.venue_name,
      'venueAddress', v_next.venue_address,
      'onlineUrl', v_next.online_url,
      'capacity', v_next.capacity,
      'registrationOpensAt', (extract(epoch from v_next.registration_opens_at) * 1000)::bigint,
      'registrationClosesAt', (extract(epoch from v_next.registration_closes_at) * 1000)::bigint,
      'status', v_next.status,
      'createdBy', v_next.created_by,
      'createdAt', (extract(epoch from v_next.created_at) * 1000)::bigint,
      'updatedAt', (extract(epoch from v_next.updated_at) * 1000)::bigint,
      'registeredCount', v_count,
      'remaining', greatest(v_next.capacity - v_count, 0)
    )
  );
exception
  when unique_violation then
    return jsonb_build_object('ok', false, 'reason', 'slug-taken');
end;
$$;

-- Server-only execution: revoke from browser roles, grant to the server role
-- that the repository uses. Supabase's service_role bypasses RLS and is the
-- intended caller; anon/authenticated must not call these directly.
revoke all on function public.register_for_event(uuid, uuid, timestamptz) from public;
revoke all on function public.cancel_event_registration(uuid, uuid, timestamptz) from public;
revoke all on function public.update_event_guarded(uuid, uuid, boolean, jsonb) from public;

do $$
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'revoke all on function public.register_for_event(uuid, uuid, timestamptz) from anon';
    execute 'revoke all on function public.cancel_event_registration(uuid, uuid, timestamptz) from anon';
    execute 'revoke all on function public.update_event_guarded(uuid, uuid, boolean, jsonb) from anon';
  end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    execute 'revoke all on function public.register_for_event(uuid, uuid, timestamptz) from authenticated';
    execute 'revoke all on function public.cancel_event_registration(uuid, uuid, timestamptz) from authenticated';
    execute 'revoke all on function public.update_event_guarded(uuid, uuid, boolean, jsonb) from authenticated';
  end if;
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    execute 'grant execute on function public.register_for_event(uuid, uuid, timestamptz) to service_role';
    execute 'grant execute on function public.cancel_event_registration(uuid, uuid, timestamptz) to service_role';
    execute 'grant execute on function public.update_event_guarded(uuid, uuid, boolean, jsonb) to service_role';
  end if;
end;
$$;

comment on function public.register_for_event(uuid, uuid, timestamptz) is
  'Atomic event registration: row lock, window check, duplicate rejection, capacity enforcement, insert, committed count.';
comment on function public.cancel_event_registration(uuid, uuid, timestamptz) is
  'Atomic registration cancellation returning the committed active count.';
comment on function public.update_event_guarded(uuid, uuid, boolean, jsonb) is
  'Ownership-checked, capacity-safe partial event update under a row lock.';
