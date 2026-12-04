begin;

create or replace function public.update_member_profile(
  p_target uuid,
  p_display_name text,
  p_member_code text
)
returns void
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  actor_role public.member_role;
  target_role public.member_role;
begin
  if auth.uid() is null then
    raise exception 'Authentication required';
  end if;

  actor_role := public.current_role();

  select role into target_role
  from public.profiles
  where id = p_target
  for update;

  if not found then
    raise exception 'Member not found';
  end if;

  if p_target = auth.uid() or target_role = 'Owner' then
    raise exception 'Profile is protected';
  end if;

  if actor_role = 'Owner' then
    null;
  elsif actor_role = 'Co-owner'
        and target_role in ('Admin', 'Member') then
    null;
  elsif actor_role = 'Admin'
        and target_role = 'Member' then
    null;
  else
    raise exception 'Insufficient permission';
  end if;

  if length(trim(coalesce(p_display_name, ''))) not between 2 and 40
     or length(trim(coalesce(p_member_code, ''))) not between 3 and 32 then
    raise exception 'Invalid member data';
  end if;

  if exists (
    select 1 from public.profiles
    where member_code = trim(p_member_code)
      and id <> p_target
  ) then
    raise exception 'Member code already exists';
  end if;

  update public.profiles
  set display_name = trim(p_display_name),
      member_code = trim(p_member_code)
  where id = p_target;
end;
$$;

revoke all on function
public.update_member_profile(uuid, text, text)
from public, anon;

grant execute on function
public.update_member_profile(uuid, text, text)
to authenticated;

commit;
