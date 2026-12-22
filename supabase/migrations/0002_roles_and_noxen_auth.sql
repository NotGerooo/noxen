-- Noxen Launcher - Roles (user/admin) y registro nativo Noxen (correo + contrasena)
alter table public.profiles add column if not exists role text not null default 'user';

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'profiles_role_check') then
    alter table public.profiles add constraint profiles_role_check check (role in ('user', 'admin'));
  end if;
end $$;

-- Solo permitir que authenticated edite sus datos de perfil, nunca la columna role.
revoke insert, update on table public.profiles from authenticated;
grant insert (id, username, display_name, avatar_url, avatar_path) on table public.profiles to authenticated;
grant update (username, display_name, avatar_url, avatar_path) on table public.profiles to authenticated;

create or replace function public.protect_profile_role()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if current_setting('role', true) in ('authenticated', 'anon') then
    if tg_op = 'INSERT' then
      new.role := 'user';
    elsif tg_op = 'UPDATE' and new.role is distinct from old.role then
      raise exception 'No puedes cambiar el rol de tu cuenta';
    end if;
  end if;
  return new;
end;
$$;

revoke all on function public.protect_profile_role() from public, anon, authenticated;
drop trigger if exists trg_protect_profile_role on public.profiles;
create trigger trg_protect_profile_role
  before insert or update on public.profiles
  for each row execute function public.protect_profile_role();

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_display text;
  v_raw_user text;
  v_base text;
  v_candidate text;
  v_suffix text;
  v_avatar text;
  v_try int := 0;
begin
  v_display := btrim(coalesce(new.raw_user_meta_data->>'display_name', new.raw_user_meta_data->>'full_name', new.raw_user_meta_data->>'name', split_part(coalesce(new.email, ''), '@', 1), ''));
  if char_length(v_display) < 1 then v_display := 'Jugador Noxen'; end if;
  v_display := left(v_display, 40);

  v_raw_user := btrim(coalesce(new.raw_user_meta_data->>'username', ''));
  if v_raw_user <> '' then
    v_base := regexp_replace(v_raw_user, '[^a-zA-Z0-9._-]', '', 'g');
  else
    v_base := regexp_replace(lower(split_part(coalesce(new.email, ''), '@', 1)), '[^a-z0-9._-]', '', 'g');
  end if;
  v_suffix := substr(replace(new.id::text, '-', ''), 1, 8);
  if char_length(v_base) < 3 then v_base := 'noxen_' || v_suffix; end if;
  v_base := left(v_base, 20);
  v_candidate := v_base;

  while exists (select 1 from public.profiles p where lower(p.username) = lower(v_candidate)) and v_try < 6 loop
    v_try := v_try + 1;
    v_candidate := left(v_base, 14) || '_' || substr(md5(new.id::text || v_try::text), 1, 5);
  end loop;

  v_avatar := nullif(btrim(coalesce(new.raw_user_meta_data->>'avatar_url', new.raw_user_meta_data->>'picture', '')), '');
  if v_avatar is not null and (v_avatar not like 'https://%' or char_length(v_avatar) > 500) then
    v_avatar := null;
  end if;

  insert into public.profiles (id, username, display_name, avatar_url, avatar_path, role)
  values (new.id, v_candidate, v_display, v_avatar, null, 'user')
  on conflict (id) do nothing;
  return new;
end;
$$;

revoke all on function public.handle_new_user() from public, anon, authenticated;

-- Permitir comprobar disponibilidad de usuario tambien durante el registro (solo devuelve boolean).
create or replace function public.is_username_available(candidate text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_clean text := btrim(coalesce(candidate, ''));
begin
  if char_length(v_clean) < 3 or char_length(v_clean) > 20 then return false; end if;
  if v_clean !~ '^[a-zA-Z0-9._-]+$' then return false; end if;
  return not exists (
    select 1 from public.profiles p
    where lower(p.username) = lower(v_clean)
      and p.id <> coalesce(auth.uid(), '00000000-0000-0000-0000-000000000000'::uuid)
  );
end;
$$;

revoke all on function public.is_username_available(text) from public;
grant execute on function public.is_username_available(text) to anon, authenticated;

-- Asignar rol admin a la cuenta principal de NotGerooo.
update public.profiles p
set role = 'admin'
from auth.users u
where p.id = u.id
  and lower(u.email) = 'geroniminlopezt@gmail.com';
