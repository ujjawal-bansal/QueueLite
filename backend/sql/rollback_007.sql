-- Prefer a coordinated code rollback after draining reservations. Archive new
-- columns and reconcile consent first. Refuse to discard any new visit data.
begin;
set local lock_timeout = '5s';
lock table public.clinics, public.tokens, public.opd_invites in access exclusive mode;
do $$
begin
 if exists (select from public.tokens where remote or registration_key is not null
                or checked_in_at is not null or revision <> 0 or notify_allowed or status='cancelled')
    or exists (select from public.opd_invites)
    or exists (select from public.clinics where policy_version <> 0) then
    raise exception 'OPD activity exists. Keep the data and use a forward fix.';
 end if;
end $$;
drop table public.opd_invites;
drop index public.tokens_one_consultation;
drop index public.tokens_registration_once;
alter table public.tokens drop constraint tokens_status_check,
 add constraint tokens_status_check check(status in ('waiting','in_progress','done','no_show')),
 drop column registration_key, drop column revision, drop column remote,
 drop column passed_at_check_in, drop column checked_in_at, drop column notify_allowed;
alter table public.clinics drop column paused_until, drop column closed_on, drop column policy_version;
commit;
