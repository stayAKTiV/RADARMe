-- RADARMe Phase Three foundation
-- Migration: 0001_initial_radarme_foundation
-- Scope: server-owned accounts plus the first event-registration domain.
-- No users, events, credentials, or development fixtures are inserted here.

create extension if not exists pgcrypto;

create or replace function public.set_updated_at()
returns trigger
language plpgsql
security invoker
set search_path = public
as $$
begin
  new.updated_at = timezone('utc', now());
  return new;
end;
$$;

create table if not exists public.users (
  id uuid primary key default gen_random_uuid(),
  email text not null,
  password_hash text not null,
  display_name text not null,
  role text not null default 'artist',
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  username text,
  artist_role text not null default '',
  city text not null default '',
  genres jsonb not null default '[]'::jsonb,
  onboarded_at timestamptz,
  email_verified boolean not null default false,
  constraint users_role_check check (role in ('artist', 'admin')),
  constraint users_genres_array_check check (jsonb_typeof(genres) = 'array')
);

create unique index if not exists users_email_lower_uidx
  on public.users (lower(email));

create unique index if not exists users_username_lower_uidx
  on public.users (lower(username))
  where username is not null;

create index if not exists users_role_idx
  on public.users (role);

create trigger users_set_updated_at
before update on public.users
for each row execute function public.set_updated_at();

create table if not exists public.events (
  id uuid primary key default gen_random_uuid(),
  slug text not null,
  title text not null,
  description text not null default '',
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  timezone text not null,
  venue_name text,
  venue_address text,
  online_url text,
  capacity integer not null,
  registration_opens_at timestamptz,
  registration_closes_at timestamptz,
  status text not null default 'draft',
  created_by uuid references public.users(id) on delete restrict,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  constraint events_slug_check check (slug <> ''),
  constraint events_title_check check (title <> ''),
  constraint events_timezone_check check (timezone <> ''),
  constraint events_capacity_check check (capacity > 0),
  constraint events_time_order_check check (ends_at > starts_at),
  constraint events_registration_window_check check (
    registration_closes_at is null
    or registration_opens_at is null
    or registration_closes_at > registration_opens_at
  ),
  constraint events_status_check check (
    status in ('draft', 'published', 'cancelled', 'completed')
  ),
  constraint events_location_check check (
    venue_name is not null
    or online_url is not null
  )
);

create unique index if not exists events_slug_uidx
  on public.events (slug);

create index if not exists events_discovery_idx
  on public.events (status, starts_at);

create index if not exists events_registration_window_idx
  on public.events (registration_opens_at, registration_closes_at);

create trigger events_set_updated_at
before update on public.events
for each row execute function public.set_updated_at();

create table if not exists public.event_registrations (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.events(id) on delete cascade,
  user_id uuid not null references public.users(id) on delete cascade,
  reference text not null,
  status text not null default 'registered',
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  cancelled_at timestamptz,
  constraint event_registrations_reference_check check (reference <> ''),
  constraint event_registrations_status_check check (
    status in ('registered', 'cancelled')
  ),
  constraint event_registrations_cancelled_at_check check (
    (status = 'cancelled' and cancelled_at is not null)
    or (status = 'registered' and cancelled_at is null)
  )
);

create unique index if not exists event_registrations_reference_uidx
  on public.event_registrations (reference);

create unique index if not exists event_registrations_active_user_event_uidx
  on public.event_registrations (event_id, user_id)
  where status = 'registered';

create index if not exists event_registrations_user_idx
  on public.event_registrations (user_id, created_at desc);

create index if not exists event_registrations_event_status_idx
  on public.event_registrations (event_id, status);

create trigger event_registrations_set_updated_at
before update on public.event_registrations
for each row execute function public.set_updated_at();

-- The application currently uses server-only access and custom signed sessions.
-- Keep the tables inaccessible to browser roles until explicit RLS policies are
-- designed alongside the server repository adapter. Supabase service-role or
-- direct server credentials bypass these policies; neither belongs in a client.
alter table public.users enable row level security;
alter table public.events enable row level security;
alter table public.event_registrations enable row level security;

comment on table public.users is
  'RADARMe account records. Password hashes are server-only and never exposed to clients.';
comment on table public.events is
  'Owner-controlled RADARStore and MotherLand events. Only published rows are public discovery candidates.';
comment on table public.event_registrations is
  'Authenticated artist participation. Active duplicate registration is prevented by a partial unique index.';
comment on column public.events.capacity is
  'Authoritative maximum registration count. Reservation logic must run in a database transaction.';
comment on column public.event_registrations.reference is
  'Unique confirmation reference generated by the server.';
