-- Noxen Launcher - Bucket privado shared-mods y soporte para mods locales en instancias compartidas
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('shared-mods', 'shared-mods', false, 52428800, array['application/java-archive', 'application/octet-stream'])
on conflict (id) do update
  set public = false,
      file_size_limit = 52428800,
      allowed_mime_types = array['application/java-archive', 'application/octet-stream'];

drop policy if exists shared_mods_insert_own on storage.objects;
create policy shared_mods_insert_own on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'shared-mods'
    and storage.objects.name not like '%..%'
    and storage.objects.name ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{40}\.jar$'
    and (storage.foldername(storage.objects.name))[1] = (select auth.uid())::text
  );

drop policy if exists shared_mods_update_own on storage.objects;
create policy shared_mods_update_own on storage.objects
  for update to authenticated
  using (
    bucket_id = 'shared-mods'
    and (storage.foldername(storage.objects.name))[1] = (select auth.uid())::text
  )
  with check (
    bucket_id = 'shared-mods'
    and storage.objects.name not like '%..%'
    and storage.objects.name ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{40}\.jar$'
    and (storage.foldername(storage.objects.name))[1] = (select auth.uid())::text
  );

drop policy if exists shared_mods_delete_own on storage.objects;
create policy shared_mods_delete_own on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'shared-mods'
    and (storage.foldername(storage.objects.name))[1] = (select auth.uid())::text
  );

drop policy if exists shared_mods_select_visible on storage.objects;
create policy shared_mods_select_visible on storage.objects
  for select to authenticated
  using (
    bucket_id = 'shared-mods'
    and storage.objects.name ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{40}\.jar$'
    and (
      (storage.foldername(storage.objects.name))[1] = (select auth.uid())::text
      or exists (
        select 1
        from public.shared_instances s
        where s.owner_id::text = (storage.foldername(storage.objects.name))[1]
          and not public.is_blocked_with(s.owner_id)
          and (s.visibility = 'public' or (s.visibility = 'friends' and public.are_friends(s.owner_id)))
          and exists (
            select 1
            from jsonb_array_elements(s.manifest->'files') f
            where lower(coalesce(f->>'source', '')) = 'local'
              and lower(coalesce(f->>'fileId', '')) = lower(substring(storage.objects.name from '/([0-9a-fA-F]{40})\.jar$'))
          )
      )
    )
  );

create or replace function public.validate_shared_instance_manifest()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_code text; v_try int := 0; v_item jsonb; v_mods int := 0;
  v_path text; v_src text; v_pid text; v_fid text; v_sha text; v_type text; v_size bigint;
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
    if v_src not in ('modrinth', 'curseforge', 'local') then raise exception 'Origen de mod no permitido'; end if;
    v_path := coalesce(v_item->>'path', '');
    if v_path !~ '^(mods|resourcepacks|shaderpacks)/.+$' or position(chr(92) in v_path) > 0 or position(':' in v_path) > 0
       or position('..' in v_path) > 0 or position('//' in v_path) > 0 or lower(v_path) ~ '%2e|%2f|%5c'
       or v_path ~ '[[:cntrl:]]' or v_path ~ '[/ .]$' or v_path ~ '/\.' then
      raise exception 'Ruta de archivo insegura en el manifiesto';
    end if;
    v_pid := coalesce(v_item->>'projectId', ''); v_fid := coalesce(v_item->>'fileId', '');
    v_sha := coalesce(v_item->>'sha1', '');
    v_type := lower(coalesce(v_item->>'type', 'mod'));
    if v_src = 'curseforge' and (v_pid !~ '^[0-9]{1,16}$' or v_fid !~ '^[0-9]{1,16}$') then raise exception 'ID de CurseForge invalido'; end if;
    if v_src = 'modrinth' and (v_pid !~ '^[a-zA-Z0-9_-]{1,64}$' or v_fid !~ '^[a-zA-Z0-9_-]{1,64}$') then raise exception 'ID de Modrinth invalido'; end if;
    if v_src = 'local' then
      if v_type <> 'mod' or lower(v_path) !~ '^mods/[^/]+\.jar$' then raise exception 'Solo se permiten mods/*.jar para origen local'; end if;
      if v_pid <> 'local' then raise exception 'projectId local invalido'; end if;
      if v_fid !~ '^[0-9a-fA-F]{40}$' or v_sha !~ '^[0-9a-fA-F]{40}$' or lower(v_fid) <> lower(v_sha) then raise exception 'SHA-1 local invalido'; end if;
      if jsonb_typeof(v_item->'size') <> 'number' then raise exception 'Tamano local invalido'; end if;
      v_size := (v_item->>'size')::bigint;
      if v_size < 1 or v_size > 52428800 then raise exception 'Mod local excede el limite de 50 MB'; end if;
    else
      if v_sha <> '' and v_sha !~ '^[0-9a-fA-F]{40}$' then raise exception 'SHA-1 invalido'; end if;
    end if;
    if v_type = 'mod' then v_mods := v_mods + 1; end if;
  end loop;
  new.mods_count := v_mods;
  if octet_length(new.manifest::text) + coalesce(octet_length(new.icon_data_url), 0) > 102400 then
    raise exception 'El manifiesto supera el limite de 100 KB';
  end if;
  return new;
end;
$$;
alter function public.validate_shared_instance_manifest() security definer;
alter function public.validate_shared_instance_manifest() set search_path = '';
revoke all on function public.validate_shared_instance_manifest() from public, anon, authenticated;
