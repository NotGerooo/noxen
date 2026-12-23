-- Noxen Launcher - Chats con adjuntos (capturas privadas e instancias compartidas)
create or replace function public.try_uuid(p text)
returns uuid language sql immutable set search_path = '' as $$
  select case when p ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then p::uuid else null end;
$$;
revoke all on function public.try_uuid(text) from public, anon;
grant execute on function public.try_uuid(text) to authenticated;

alter table public.friend_messages add column if not exists msg_type text not null default 'text';
alter table public.friend_messages add column if not exists shared_instance_id uuid references public.shared_instances(id) on delete set null;
alter table public.friend_messages add column if not exists attachment_path text;
alter table public.friend_messages add column if not exists attachment_name text;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'friend_messages_type_chk') then
    alter table public.friend_messages add constraint friend_messages_type_chk check (msg_type in ('text', 'instance', 'screenshot'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'friend_messages_path_chk') then
    alter table public.friend_messages add constraint friend_messages_path_chk check (attachment_path is null or (char_length(attachment_path) <= 200 and attachment_path not like '%..%' and attachment_path ~ '^[0-9a-fA-F-]{36}/[0-9a-fA-F-]{36}/[0-9a-zA-Z_-]+\.(png|jpg|webp)$'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'friend_messages_name_chk') then
    alter table public.friend_messages add constraint friend_messages_name_chk check (attachment_name is null or char_length(attachment_name) <= 120);
  end if;
end $$;
grant insert (msg_type, shared_instance_id, attachment_path, attachment_name) on table public.friend_messages to authenticated;
drop policy if exists friend_messages_insert on public.friend_messages;
create policy friend_messages_insert on public.friend_messages
  for insert to authenticated with check (
    (select auth.uid()) = sender_id and sender_id <> recipient_id
    and public.are_friends(recipient_id) and not public.is_blocked_with(recipient_id)
    and (msg_type <> 'screenshot' or (attachment_path is not null and attachment_path like sender_id::text || '/' || recipient_id::text || '/%'))
    and (msg_type <> 'instance' or shared_instance_id is not null)
  );
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('chat-screenshots', 'chat-screenshots', false, 2097152, array['image/png', 'image/jpeg', 'image/webp'])
on conflict (id) do update set public = false, file_size_limit = 2097152, allowed_mime_types = array['image/png', 'image/jpeg', 'image/webp'];
drop policy if exists chat_shots_insert on storage.objects;
create policy chat_shots_insert on storage.objects for insert to authenticated with check (
  bucket_id = 'chat-screenshots' and name not like '%..%'
  and (storage.foldername(name))[1] = (select auth.uid())::text
  and public.are_friends(public.try_uuid((storage.foldername(name))[2]))
);
drop policy if exists chat_shots_select on storage.objects;
create policy chat_shots_select on storage.objects for select to authenticated using (
  bucket_id = 'chat-screenshots' and (
    ((storage.foldername(name))[1] = (select auth.uid())::text and not public.is_blocked_with(public.try_uuid((storage.foldername(name))[2])))
    or ((storage.foldername(name))[2] = (select auth.uid())::text and not public.is_blocked_with(public.try_uuid((storage.foldername(name))[1])))
  )
);
drop policy if exists chat_shots_delete on storage.objects;
create policy chat_shots_delete on storage.objects for delete to authenticated using (
  bucket_id = 'chat-screenshots' and (storage.foldername(name))[1] = (select auth.uid())::text
);
