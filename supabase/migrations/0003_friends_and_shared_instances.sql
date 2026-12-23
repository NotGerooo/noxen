-- Noxen Launcher - Etapa 4: amigos, bloqueos e instancias compartidas (RLS estricto)
-- No modifica public.profiles ni sus columnas/permisos existentes (role, avatars, mc_*).

create table if not exists public.user_blocks (
  blocker_id uuid not null references auth.users(id) on delete cascade,
  blocked_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default timezone('utc', now()),
  primary key (blocker_id, blocked_id),
  constraint user_blocks_no_self check (blocker_id <> blocked_id)
);
create index if not exists user_blocks_blocked_idx on public.user_blocks (blocked_id);
alter table public.user_blocks enable row level security;
revoke all on table public.user_blocks from public, anon;
grant select, delete on table public.user_blocks to authenticated;
grant insert (blocker_id, blocked_id) on table public.user_blocks to authenticated;
drop policy if exists user_blocks_select_own on public.user_blocks;
create policy user_blocks_select_own on public.user_blocks
  for select to authenticated using ((select auth.uid()) = blocker_id);
drop policy if exists user_blocks_insert_own on public.user_blocks;
create policy user_blocks_insert_own on public.user_blocks
  for insert to authenticated with check ((select auth.uid()) = blocker_id and blocker_id <> blocked_id);
drop policy if exists user_blocks_delete_own on public.user_blocks;
create policy user_blocks_delete_own on public.user_blocks
  for delete to authenticated using ((select auth.uid()) = blocker_id);

create table if not exists public.friendships (
  id uuid primary key default gen_random_uuid(),
  requester_id uuid not null references auth.users(id) on delete cascade,
  addressee_id uuid not null references auth.users(id) on delete cascade,
  status text not null default 'pending' check (status in ('pending', 'accepted')),
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  constraint friendships_no_self check (requester_id <> addressee_id)
);
create unique index if not exists friendships_pair_uidx
  on public.friendships (least(requester_id, addressee_id), greatest(requester_id, addressee_id));
create index if not exists friendships_requester_idx on public.friendships (requester_id);
create index if not exists friendships_addressee_idx on public.friendships (addressee_id);
drop trigger if exists trg_friendships_updated_at on public.friendships;
create trigger trg_friendships_updated_at
  before update on public.friendships for each row execute function public.set_updated_at();

create or replace function public.is_blocked_with(other_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select auth.uid() is not null and other_id is not null and exists (
    select 1 from public.user_blocks b
    where (b.blocker_id = auth.uid() and b.blocked_id = other_id)
       or (b.blocker_id = other_id and b.blocked_id = auth.uid())
  );
$$;
revoke all on function public.is_blocked_with(uuid) from public, anon;
grant execute on function public.is_blocked_with(uuid) to authenticated;

create or replace function public.are_friends(other_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select auth.uid() is not null and other_id is not null
    and not public.is_blocked_with(other_id)
    and exists (
      select 1 from public.friendships f
      where f.status = 'accepted'
        and ((f.requester_id = auth.uid() and f.addressee_id = other_id)
          or (f.requester_id = other_id and f.addressee_id = auth.uid()))
    );
$$;
revoke all on function public.are_friends(uuid) from public, anon;
grant execute on function public.are_friends(uuid) to authenticated;

create or replace function public.cleanup_friendship_on_block()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  delete from public.friendships
  where (requester_id = new.blocker_id and addressee_id = new.blocked_id)
     or (requester_id = new.blocked_id and addressee_id = new.blocker_id);
  return new;
end;
$$;
revoke all on function public.cleanup_friendship_on_block() from public, anon, authenticated;
drop trigger if exists trg_user_blocks_cleanup_friendship on public.user_blocks;
create trigger trg_user_blocks_cleanup_friendship
  after insert on public.user_blocks for each row execute function public.cleanup_friendship_on_block();

alter table public.friendships enable row level security;
revoke all on table public.friendships from public, anon;
grant select, delete on table public.friendships to authenticated;
grant insert (requester_id, addressee_id, status) on table public.friendships to authenticated;
grant update (status) on table public.friendships to authenticated;
drop policy if exists friendships_select_own on public.friendships;
create policy friendships_select_own on public.friendships
  for select to authenticated using (
    ((select auth.uid()) = requester_id or (select auth.uid()) = addressee_id)
    and not public.is_blocked_with(case when (select auth.uid()) = requester_id then addressee_id else requester_id end)
  );
drop policy if exists friendships_insert_request on public.friendships;
create policy friendships_insert_request on public.friendships
  for insert to authenticated with check (
    (select auth.uid()) = requester_id and requester_id <> addressee_id
    and status = 'pending' and not public.is_blocked_with(addressee_id)
  );
drop policy if exists friendships_update_accept on public.friendships;
create policy friendships_update_accept on public.friendships
  for update to authenticated
  using ((select auth.uid()) = addressee_id and status = 'pending' and not public.is_blocked_with(requester_id))
  with check ((select auth.uid()) = addressee_id and status = 'accepted' and not public.is_blocked_with(requester_id));
drop policy if exists friendships_delete_own on public.friendships;
create policy friendships_delete_own on public.friendships
  for delete to authenticated using ((select auth.uid()) = requester_id or (select auth.uid()) = addressee_id);

create table if not exists public.shared_instances (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 60),
  mc_version text not null check (char_length(btrim(mc_version)) between 1 and 32),
  loader text not null check (char_length(btrim(loader)) between 1 and 24 and loader ~ '^[a-zA-Z0-9 _.-]+$'),
  icon_preset text check (icon_preset is null or char_length(icon_preset) <= 40),
  icon_data_url text check (icon_data_url is null or ((icon_data_url like 'data:image/png;base64,%' or icon_data_url like 'data:image/jpeg;base64,%' or icon_data_url like 'data:image/webp;base64,%') and octet_length(icon_data_url) <= 28000)),
  visibility text not null default 'private' check (visibility in ('private', 'friends', 'public')),
  share_code text not null check (share_code ~ '^NOXEN-[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{6}$'),
  mods_count integer not null default 0 check (mods_count between 0 and 2000),
  manifest jsonb not null check (jsonb_typeof(manifest) = 'object' and manifest->>'format' = 'noxen-instance' and jsonb_typeof(manifest->'format_version') = 'number' and manifest->>'format_version' = '2' and jsonb_typeof(manifest->'files') = 'array' and octet_length(manifest::text) <= 102400),
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  constraint shared_instances_total_size check (octet_length(manifest::text) + coalesce(octet_length(icon_data_url), 0) <= 102400)
);
create unique index if not exists shared_instances_share_code_uidx on public.shared_instances (upper(share_code));
create index if not exists shared_instances_owner_idx on public.shared_instances (owner_id);
create index if not exists shared_instances_public_idx on public.shared_instances (visibility) where visibility = 'public';

create or replace function public.generate_noxen_share_code()
returns text language plpgsql volatile set search_path = '' as $$
declare
  v_alpha text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  v_hash bytea := pg_catalog.sha256(pg_catalog.convert_to(pg_catalog.gen_random_uuid()::text || pg_catalog.clock_timestamp()::text, 'utf8'));
  v_out text := 'NOXEN-';
  i int;
begin
  for i in 0..5 loop
    v_out := v_out || pg_catalog.substr(v_alpha, 1 + (pg_catalog.get_byte(v_hash, i) & 31), 1);
  end loop;
  return v_out;
end;
$$;
revoke all on function public.generate_noxen_share_code() from public, anon, authenticated;

create or replace function public.validate_shared_instance_manifest()
returns trigger language plpgsql set search_path = '' as $$
declare
  v_code text; v_try int := 0; v_item jsonb; v_mods int := 0;
  v_path text; v_src text; v_pid text; v_fid text; v_sha text;
begin
  if tg_op = 'UPDATE' and current_setting('role', true) in ('authenticated', 'anon') then
    if new.owner_id is distinct from old.owner_id or new.share_code is distinct from old.share_code then
      raise exception 'owner_id y share_code son inmutables';
    end if;
  end if;
  if tg_op = 'INSERT' then
    loop
      v_try := v_try + 1;
      v_code := public.generate_noxen_share_code();
      exit when not exists (select 1 from public.shared_instances s where upper(s.share_code) = upper(v_code));
      if v_try >= 12 then raise exception 'No se pudo generar un codigo unico'; end if;
    end loop;
    new.share_code := v_code;
  end if;
  if exists (select 1 from jsonb_object_keys(new.manifest) k where k not in ('format','format_version','name','version','loader','loader_version','icon_preset','files','exported_at')) then
    raise exception 'El manifiesto contiene campos no permitidos';
  end if;
  if jsonb_array_length(new.manifest->'files') > 2000 then
    raise exception 'Demasiados archivos en el manifiesto';
  end if;
  for v_item in select value from jsonb_array_elements(new.manifest->'files') loop
    if jsonb_typeof(v_item) <> 'object' then raise exception 'Entrada de mod invalida'; end if;
    if exists (select 1 from jsonb_object_keys(v_item) k where k not in ('path','type','source','projectId','fileId','sha1','size','enabled')) then
      raise exception 'Entrada de mod con campos no permitidos';
    end if;
    v_src := lower(coalesce(v_item->>'source', ''));
    if v_src not in ('modrinth', 'curseforge') then raise exception 'Origen de mod no permitido'; end if;
    v_path := coalesce(v_item->>'path', '');
    if v_path !~ '^(mods|resourcepacks|shaderpacks)/.+$' or position(chr(92) in v_path) > 0 or position(':' in v_path) > 0
       or position('..' in v_path) > 0 or position('//' in v_path) > 0 or lower(v_path) ~ '%2e|%2f|%5c'
       or v_path ~ '[[:cntrl:]]' or v_path ~ '[/ .]$' or v_path ~ '/\.' then
      raise exception 'Ruta de archivo insegura en el manifiesto';
    end if;
    v_pid := coalesce(v_item->>'projectId', ''); v_fid := coalesce(v_item->>'fileId', '');
    if v_src = 'curseforge' and (v_pid !~ '^[0-9]{1,16}$' or v_fid !~ '^[0-9]{1,16}$') then raise exception 'ID de CurseForge invalido'; end if;
    if v_src = 'modrinth' and (v_pid !~ '^[a-zA-Z0-9_-]{1,64}$' or v_fid !~ '^[a-zA-Z0-9_-]{1,64}$') then raise exception 'ID de Modrinth invalido'; end if;
    v_sha := coalesce(v_item->>'sha1', '');
    if v_sha <> '' and v_sha !~ '^[0-9a-fA-F]{40}$' then raise exception 'SHA-1 invalido'; end if;
    if coalesce(v_item->>'type', 'mod') = 'mod' then v_mods := v_mods + 1; end if;
  end loop;
  new.mods_count := v_mods;
  if octet_length(new.manifest::text) + coalesce(octet_length(new.icon_data_url), 0) > 102400 then
    raise exception 'El manifiesto supera el limite de 100 KB';
  end if;
  return new;
end;
$$;
revoke all on function public.validate_shared_instance_manifest() from public, anon, authenticated;
drop trigger if exists trg_shared_instances_validate on public.shared_instances;
create trigger trg_shared_instances_validate
  before insert or update on public.shared_instances for each row execute function public.validate_shared_instance_manifest();
drop trigger if exists trg_shared_instances_updated_at on public.shared_instances;
create trigger trg_shared_instances_updated_at
  before update on public.shared_instances for each row execute function public.set_updated_at();

alter table public.shared_instances enable row level security;
revoke all on table public.shared_instances from public, anon;
grant select, delete on table public.shared_instances to authenticated;
grant insert (owner_id, name, mc_version, loader, icon_preset, icon_data_url, visibility, manifest) on table public.shared_instances to authenticated;
grant update (name, mc_version, loader, icon_preset, icon_data_url, visibility, manifest) on table public.shared_instances to authenticated;
drop policy if exists shared_instances_select_policy on public.shared_instances;
create policy shared_instances_select_policy on public.shared_instances
  for select to authenticated using (
    (select auth.uid()) = owner_id
    or (not public.is_blocked_with(owner_id) and (visibility = 'public' or (visibility = 'friends' and public.are_friends(owner_id))))
  );
drop policy if exists shared_instances_insert_own on public.shared_instances;
create policy shared_instances_insert_own on public.shared_instances
  for insert to authenticated with check ((select auth.uid()) = owner_id);
drop policy if exists shared_instances_update_own on public.shared_instances;
create policy shared_instances_update_own on public.shared_instances
  for update to authenticated using ((select auth.uid()) = owner_id) with check ((select auth.uid()) = owner_id);
drop policy if exists shared_instances_delete_own on public.shared_instances;
create policy shared_instances_delete_own on public.shared_instances
  for delete to authenticated using ((select auth.uid()) = owner_id);

create or replace function public.find_user_by_exact_username(p_username text)
returns table (id uuid, username text, display_name text, avatar_url text, mc_username text, relation text)
language sql stable security definer set search_path = '' as $$
  select
    p.id,
    p.username,
    p.display_name,
    case when p.avatar_url like 'https://%' then p.avatar_url else null end,
    nullif(btrim(coalesce(to_jsonb(p)->>'mc_username', '')), ''),
    case
      when p.id = auth.uid() then 'self'
      when exists (select 1 from public.user_blocks b where b.blocker_id = auth.uid() and b.blocked_id = p.id) then 'blocked_by_me'
      else coalesce((
        select case
          when f.status = 'accepted' then 'friend'
          when f.requester_id = auth.uid() then 'pending_out'
          else 'pending_in'
        end
        from public.friendships f
        where (f.requester_id = auth.uid() and f.addressee_id = p.id)
           or (f.requester_id = p.id and f.addressee_id = auth.uid())
        limit 1
      ), 'none')
    end
  from public.profiles p
  where auth.uid() is not null
    and char_length(btrim(coalesce(p_username, ''))) between 3 and 20
    and btrim(coalesce(p_username, '')) ~ '^[a-zA-Z0-9._-]+$'
    and lower(p.username) = lower(btrim(p_username))
    and not exists (select 1 from public.user_blocks b where b.blocker_id = p.id and b.blocked_id = auth.uid())
  limit 1;
$$;
revoke all on function public.find_user_by_exact_username(text) from public, anon;
grant execute on function public.find_user_by_exact_username(text) to authenticated;

create or replace function public.list_my_friends()
returns table (friendship_id uuid, user_id uuid, username text, display_name text, avatar_url text, mc_username text, shared_count bigint)
language sql stable security definer set search_path = '' as $$
  select
    f.id,
    p.id,
    p.username,
    p.display_name,
    case when p.avatar_url like 'https://%' then p.avatar_url else null end,
    nullif(btrim(coalesce(to_jsonb(p)->>'mc_username', '')), ''),
    (select count(*) from public.shared_instances s where s.owner_id = p.id and s.visibility in ('friends', 'public'))
  from public.friendships f
  join public.profiles p on p.id = case when f.requester_id = auth.uid() then f.addressee_id else f.requester_id end
  where auth.uid() is not null
    and f.status = 'accepted'
    and (f.requester_id = auth.uid() or f.addressee_id = auth.uid())
    and not public.is_blocked_with(p.id)
  order by lower(p.username);
$$;
revoke all on function public.list_my_friends() from public, anon;
grant execute on function public.list_my_friends() to authenticated;

create or replace function public.list_friend_requests()
returns table (friendship_id uuid, direction text, user_id uuid, username text, display_name text, avatar_url text, mc_username text, created_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select
    f.id,
    case when f.requester_id = auth.uid() then 'outgoing' else 'incoming' end,
    p.id,
    p.username,
    p.display_name,
    case when p.avatar_url like 'https://%' then p.avatar_url else null end,
    nullif(btrim(coalesce(to_jsonb(p)->>'mc_username', '')), ''),
    f.created_at
  from public.friendships f
  join public.profiles p on p.id = case when f.requester_id = auth.uid() then f.addressee_id else f.requester_id end
  where auth.uid() is not null
    and f.status = 'pending'
    and (f.requester_id = auth.uid() or f.addressee_id = auth.uid())
    and not public.is_blocked_with(p.id)
  order by f.created_at desc;
$$;
revoke all on function public.list_friend_requests() from public, anon;
grant execute on function public.list_friend_requests() to authenticated;

create or replace function public.list_my_blocks()
returns table (user_id uuid, username text, display_name text, avatar_url text, created_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select
    p.id,
    p.username,
    p.display_name,
    case when p.avatar_url like 'https://%' then p.avatar_url else null end,
    b.created_at
  from public.user_blocks b
  join public.profiles p on p.id = b.blocked_id
  where auth.uid() is not null and b.blocker_id = auth.uid()
  order by b.created_at desc;
$$;
revoke all on function public.list_my_blocks() from public, anon;
grant execute on function public.list_my_blocks() to authenticated;

create or replace function public.get_visible_profile(p_user_id uuid)
returns table (id uuid, username text, display_name text, avatar_url text, mc_username text, is_friend boolean, is_self boolean)
language sql stable security definer set search_path = '' as $$
  select
    p.id,
    p.username,
    p.display_name,
    case when p.avatar_url like 'https://%' then p.avatar_url else null end,
    nullif(btrim(coalesce(to_jsonb(p)->>'mc_username', '')), ''),
    public.are_friends(p.id),
    p.id = auth.uid()
  from public.profiles p
  where auth.uid() is not null
    and p.id = p_user_id
    and (
      p.id = auth.uid()
      or (
        not public.is_blocked_with(p.id)
        and (
          public.are_friends(p.id)
          or exists (select 1 from public.shared_instances s where s.owner_id = p.id and s.visibility = 'public')
        )
      )
    );
$$;
revoke all on function public.get_visible_profile(uuid) from public, anon;
grant execute on function public.get_visible_profile(uuid) to authenticated;
