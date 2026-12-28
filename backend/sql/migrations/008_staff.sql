-- Apply after 007 before opting into named access. Shared access uses no new tables.
begin;
set local lock_timeout = '5s';
create table if not exists public.staff_accounts (
  clinic_id uuid not null references public.clinics(id),
  username text not null check (username ~ '^[a-z][a-z0-9._-]{2,31}$'),
  password_hash text,
  setup_hash text,
  setup_expires_at timestamptz,
  revision integer not null default 0 check (revision >= 0),
  primary key (clinic_id, username),
  check ((setup_hash is null) = (setup_expires_at is null)),
  check (password_hash is null or setup_hash is null)
);
create table if not exists public.staff_sessions (
  id uuid primary key default gen_random_uuid(),
  digest bytea not null unique,
  clinic_id uuid not null references public.clinics(id),
  username text not null,
  access_role text not null check (access_role in ('manager','reception')),
  expires_at timestamptz not null,
  idle_until timestamptz not null check (idle_until <= expires_at)
);
create index if not exists staff_sessions_by_actor on public.staff_sessions(clinic_id, username);
create index if not exists staff_sessions_expiry on public.staff_sessions(clinic_id, idle_until);
create table if not exists public.staff_events (
  id bigint generated always as identity primary key,
  clinic_id uuid not null references public.clinics(id),
  happened_at timestamptz not null,
  actor text not null,
  access_role text not null check (access_role in ('manager','reception')),
  action text not null,
  colleague text,
  token_day date,
  token_number integer,
  check ((token_number is null) = (token_day is null))
);
create index if not exists staff_events_recent on public.staff_events(clinic_id, id desc);
alter table public.staff_accounts enable row level security;
alter table public.staff_sessions enable row level security;
alter table public.staff_events enable row level security;
revoke all on public.staff_accounts, public.staff_sessions, public.staff_events from public, anon, authenticated;
commit;
