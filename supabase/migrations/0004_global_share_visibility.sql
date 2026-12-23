-- Noxen Launcher - Ajuste global de visibilidad de instancias compartidas
create table if not exists public.user_social_settings (
  user_id uuid primary key references auth.users(id) on delete cascade,
  default_visibility text not null default 'private' check (default_visibility in ('private', 'friends', 'public')),
  updated_at timestamptz not null default timezone('utc', now())
);
drop trigger if exists trg_user_social_settings_updated_at on public.user_social_settings;
create trigger trg_user_social_settings_updated_at
  before update on public.user_social_settings for each row execute function public.set_updated_at();

alter table public.user_social_settings enable row level security;
revoke all on table public.user_social_settings from public, anon;
grant select on table public.user_social_settings to authenticated;
grant insert (user_id, default_visibility) on table public.user_social_settings to authenticated;
grant update (default_visibility) on table public.user_social_settings to authenticated;
drop policy if exists user_social_settings_select_own on public.user_social_settings;
create policy user_social_settings_select_own on public.user_social_settings
  for select to authenticated using ((select auth.uid()) = user_id);
drop policy if exists user_social_settings_insert_own on public.user_social_settings;
create policy user_social_settings_insert_own on public.user_social_settings
  for insert to authenticated with check ((select auth.uid()) = user_id);
drop policy if exists user_social_settings_update_own on public.user_social_settings;
create policy user_social_settings_update_own on public.user_social_settings
  for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

alter table public.shared_instances add column if not exists follows_global boolean not null default true;
grant insert (follows_global) on table public.shared_instances to authenticated;
grant update (follows_global) on table public.shared_instances to authenticated;

create or replace function public.set_global_share_visibility(p_visibility text)
returns integer language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_count integer := 0;
begin
  if v_uid is null then raise exception 'Not authenticated'; end if;
  if p_visibility not in ('private', 'friends', 'public') then raise exception 'Visibilidad no valida'; end if;
  insert into public.user_social_settings (user_id, default_visibility)
  values (v_uid, p_visibility)
  on conflict (user_id) do update set default_visibility = excluded.default_visibility;
  update public.shared_instances set visibility = p_visibility where owner_id = v_uid and follows_global = true;
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;
revoke all on function public.set_global_share_visibility(text) from public, anon;
grant execute on function public.set_global_share_visibility(text) to authenticated;
