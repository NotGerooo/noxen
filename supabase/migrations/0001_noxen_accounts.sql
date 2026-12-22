-- Noxen Launcher - Etapa 1: cuentas en la web
-- Solo datos de perfil propios con RLS estricto y bucket avatars (max 512 KB).

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  username text not null,
  display_name text not null,
  avatar_url text,
  avatar_path text,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  constraint profiles_username_length check (char_length(username) between 3 and 20),
  constraint profiles_username_format check (username ~ '^[a-zA-Z0-9._-]+$'),
  constraint profiles_display_name_length check (char_length(btrim(display_name)) between 1 and 40),
  constraint profiles_avatar_url_length check (avatar_url is null or char_length(avatar_url) <= 500),
  constraint profiles_avatar_path_owner check (
    avatar_path is null
    or (avatar_path like id::text || '/%' and avatar_path not like '%..%')
  )
);

create unique index if not exists profiles_username_lower_uidx
  on public.profiles (lower(username));

alter table public.profiles enable row level security;

revoke all on table public.profiles from public, anon;
grant select, insert, update, delete on table public.profiles to authenticated;

drop policy if exists profiles_select_own on public.profiles;
create policy profiles_select_own on public.profiles
  for select to authenticated
  using ((select auth.uid()) = id);

drop policy if exists profiles_insert_own on public.profiles;
create policy profiles_insert_own on public.profiles
  for insert to authenticated
  with check ((select auth.uid()) = id);

drop policy if exists profiles_update_own on public.profiles;
create policy profiles_update_own on public.profiles
  for update to authenticated
  using ((select auth.uid()) = id)
  with check ((select auth.uid()) = id);

drop policy if exists profiles_delete_own on public.profiles;
create policy profiles_delete_own on public.profiles
  for delete to authenticated
  using ((select auth.uid()) = id);

create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at = timezone('utc', now());
  return new;
end;
$$;

revoke all on function public.set_updated_at() from public, anon, authenticated;

drop trigger if exists trg_profiles_updated_at on public.profiles;
create trigger trg_profiles_updated_at
  before update on public.profiles
  for each row execute function public.set_updated_at();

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
  v_display := btrim(coalesce(new.raw_user_meta_data->>'full_name', new.raw_user_meta_data->>'name', split_part(coalesce(new.email, ''), '@', 1), ''));
  if char_length(v_display) < 1 then v_display := 'Jugador Noxen'; end if;
  v_display := left(v_display, 40);

  v_raw_user := split_part(coalesce(new.email, ''), '@', 1);
  v_base := regexp_replace(lower(v_raw_user), '[^a-z0-9._-]', '', 'g');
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

  insert into public.profiles (id, username, display_name, avatar_url, avatar_path)
  values (new.id, v_candidate, v_display, v_avatar, null)
  on conflict (id) do nothing;
  return new;
end;
$$;

revoke all on function public.handle_new_user() from public, anon, authenticated;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

create or replace function public.is_username_available(candidate text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_clean text := btrim(coalesce(candidate, ''));
begin
  if v_uid is null then return false; end if;
  if char_length(v_clean) < 3 or char_length(v_clean) > 20 then return false; end if;
  if v_clean !~ '^[a-zA-Z0-9._-]+$' then return false; end if;
  return not exists (
    select 1 from public.profiles p
    where lower(p.username) = lower(v_clean) and p.id <> v_uid
  );
end;
$$;

revoke all on function public.is_username_available(text) from public, anon;
grant execute on function public.is_username_available(text) to authenticated;

-- Antes de llamar delete_my_account(), el cliente debe borrar los objetos del
-- usuario en el bucket avatars usando la Storage API de Supabase.
create or replace function public.delete_my_account()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'Not authenticated';
  end if;
  delete from auth.users where id = v_uid;
end;
$$;

revoke all on function public.delete_my_account() from public, anon;
grant execute on function public.delete_my_account() to authenticated;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('avatars', 'avatars', true, 524288, array['image/png', 'image/jpeg'])
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists avatars_select_own on storage.objects;
create policy avatars_select_own on storage.objects
  for select to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.uid())::text);

drop policy if exists avatars_insert_own on storage.objects;
create policy avatars_insert_own on storage.objects
  for insert to authenticated
  with check (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.uid())::text);

drop policy if exists avatars_update_own on storage.objects;
create policy avatars_update_own on storage.objects
  for update to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.uid())::text)
  with check (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.uid())::text);

drop policy if exists avatars_delete_own on storage.objects;
create policy avatars_delete_own on storage.objects
  for delete to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.uid())::text);
