-- Apply after 006, in a maintenance window with all writers stopped.
-- Refuse existing duplicate active visits. Never choose one to close automatically.
begin;
set local lock_timeout = '5s';
alter table public.clinics add column if not exists paused_until timestamptz;
alter table public.clinics add column if not exists closed_on date;
alter table public.clinics add column if not exists policy_version integer not null default 0;
alter table public.tokens add column if not exists registration_key uuid;
alter table public.tokens add column if not exists revision integer not null default 0;
alter table public.tokens add column if not exists remote boolean not null default false;
alter table public.tokens add column if not exists checked_in_at timestamptz;
-- Historical check-ins have unknown outcomes. Do not infer them from today's rank.
alter table public.tokens add column if not exists passed_at_check_in boolean;
-- No evidence of consent on pre-migration rows.
alter table public.tokens add column if not exists notify_allowed boolean not null default false;
alter table public.tokens drop constraint if exists tokens_status_check;
alter table public.tokens add constraint tokens_status_check
  check (status in ('reserved','waiting','in_progress','done','no_show','cancelled')
    and (passed_at_check_in is null or (remote and checked_in_at is not null))
    and (status <> 'reserved' or (remote and checked_in_at is null))
    and (not remote or status in ('reserved','cancelled') or checked_in_at is not null));
create unique index if not exists tokens_one_consultation
  on public.tokens(clinic_id,token_day) where status='in_progress';
create unique index if not exists tokens_registration_once
  on public.tokens(clinic_id,registration_key) where registration_key is not null;
create table if not exists public.opd_invites (
  digest bytea primary key, clinic_id uuid not null references public.clinics(id) on delete cascade,
  expires_at timestamptz not null, token_id uuid references public.tokens(id) on delete cascade
);
alter table public.opd_invites enable row level security;
create index if not exists opd_invites_expiry on public.opd_invites(clinic_id,expires_at);
commit;
