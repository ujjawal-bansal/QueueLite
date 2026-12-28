-- Rehearsal only. Preserve all individual accounts and event history after use.
begin;
set local lock_timeout = '5s';
lock table public.staff_accounts, public.staff_sessions, public.staff_events in access exclusive mode;
do $$
begin
 if exists (select from public.staff_accounts) or exists (select from public.staff_sessions)
    or exists (select from public.staff_events) then
    raise exception 'Named access activity exists. Preserve accounts and history.';
 end if;
end $$;
drop table public.staff_sessions, public.staff_accounts, public.staff_events;
commit;
