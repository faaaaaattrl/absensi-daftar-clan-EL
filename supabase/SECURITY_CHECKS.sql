-- Run after initial schema.sql, then inspect the output.
-- This migration closes default PUBLIC/anon RPC execute grants and removes direct browser writes.
begin;

revoke all on function public.record_attendance(text) from public, anon;
revoke all on function public.set_member_role(uuid, public.member_role) from public, anon;
revoke all on function public.update_attendance_settings(time, time) from public, anon;
grant execute on function public.record_attendance(text) to authenticated;
grant execute on function public.set_member_role(uuid, public.member_role) to authenticated;
grant execute on function public.update_attendance_settings(time, time) to authenticated;

revoke all on function public.current_role() from public, anon;
revoke all on function public.is_admin() from public, anon;
grant execute on function public.current_role() to authenticated;
grant execute on function public.is_admin() to authenticated;

drop policy if exists "read own profile or admin reads all" on public.profiles;
create policy "profiles_read_self_or_admin"
on public.profiles for select to authenticated
using (id = (select auth.uid()) or (select public.is_admin()));

drop policy if exists "read own attendance or admin reads all" on public.attendance;
create policy "attendance_read_self_or_admin"
on public.attendance for select to authenticated
using (user_id = (select auth.uid()) or (select public.is_admin()));

drop policy if exists "authenticated read settings" on public.app_settings;
create policy "settings_read_authenticated"
on public.app_settings for select to authenticated
using ((select auth.uid()) is not null);

drop policy if exists "admins read audit" on public.audit_log;
create policy "audit_read_owner_coowner"
on public.audit_log for select to authenticated
using ((select public.current_role()) in ('Owner','Co-owner'));

revoke insert, update, delete, truncate, references, trigger
on public.profiles, public.attendance, public.app_settings, public.audit_log
from anon, authenticated;

grant select on public.profiles, public.attendance, public.app_settings to authenticated;
grant select on public.audit_log to authenticated;

commit;

-- Verify: no direct client write grants should remain.
select grantee, table_name, privilege_type
from information_schema.role_table_grants
where table_schema='public'
  and table_name in ('profiles','attendance','app_settings','audit_log')
  and grantee in ('anon','authenticated')
order by table_name,grantee,privilege_type;
