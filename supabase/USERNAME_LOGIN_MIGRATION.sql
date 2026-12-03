-- Clan EL username login support. Run in Supabase SQL Editor.
-- Supabase Auth still stores an internal synthetic email; members only enter usernames in the app.
-- Reserved .invalid domain cannot receive mail. Disable email confirmations in Auth settings.
begin;

alter table public.profiles add column if not exists username text;

-- Populate current profiles where possible. Existing accounts without metadata
-- receive the local part of their current Auth email as a starting username.
update public.profiles p
set username = lower(coalesce(
  nullif(u.raw_user_meta_data->>'username',''),
  split_part(coalesce(u.email,''),'@',1)
))
from auth.users u
where u.id = p.id and (p.username is null or p.username = '');

-- Validate usernames and enforce case-insensitive uniqueness.
alter table public.profiles
  add constraint profiles_username_format
  check (username is null or username ~ '^[a-z0-9_]{3,24}$');
create unique index if not exists profiles_username_lower_uidx
  on public.profiles (lower(username)) where username is not null;

-- Fill username on profile creation from trusted Auth user metadata.
create or replace function public.sync_profile_username()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  auth_meta jsonb;
  auth_email text;
  candidate text;
begin
  select u.raw_user_meta_data, u.email
    into auth_meta, auth_email
  from auth.users u where u.id = new.id;

  candidate := lower(coalesce(
    nullif(auth_meta->>'username',''),
    split_part(coalesce(auth_email,''),'@',1)
  ));

  if candidate !~ '^[a-z0-9_]{3,24}$' then
    raise exception 'Username tidak valid. Gunakan 3-24 karakter huruf, angka, atau underscore.';
  end if;

  update public.profiles set username = candidate where id = new.id;
  return new;
end;
$$;

 drop trigger if exists profiles_sync_username_after_insert on public.profiles;
 create trigger profiles_sync_username_after_insert
 after insert on public.profiles
 for each row execute function public.sync_profile_username();

commit;

select id, username, display_name, role
from public.profiles
order by created_at;
