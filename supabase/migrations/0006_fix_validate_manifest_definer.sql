-- Noxen Launcher - Permitir que el trigger valide y genere share_code para authenticated
alter function public.validate_shared_instance_manifest() security definer;
alter function public.validate_shared_instance_manifest() set search_path = '';
revoke all on function public.validate_shared_instance_manifest() from public, anon, authenticated;
