-- JU-LIVE private direct messaging
create table if not exists ju_live.direct_conversations (
  id uuid primary key default gen_random_uuid(),
  user_one_id uuid not null references auth.users(id) on delete cascade,
  user_two_id uuid not null references auth.users(id) on delete cascade,
  created_by uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  last_message_at timestamptz not null default now(),
  constraint direct_conversations_distinct_users check (user_one_id <> user_two_id),
  constraint direct_conversations_creator_is_member check (created_by = user_one_id or created_by = user_two_id)
);
create unique index if not exists direct_conversations_pair_uidx
on ju_live.direct_conversations (least(user_one_id,user_two_id),greatest(user_one_id,user_two_id));
create index if not exists direct_conversations_user_one_idx on ju_live.direct_conversations(user_one_id,last_message_at desc);
create index if not exists direct_conversations_user_two_idx on ju_live.direct_conversations(user_two_id,last_message_at desc);

create table if not exists ju_live.direct_messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references ju_live.direct_conversations(id) on delete cascade,
  sender_id uuid not null references auth.users(id) on delete cascade,
  body text not null check (char_length(btrim(body)) between 1 and 2000),
  created_at timestamptz not null default now()
);
create index if not exists direct_messages_conversation_created_idx on ju_live.direct_messages(conversation_id,created_at desc);

create table if not exists ju_live.direct_message_reads (
  conversation_id uuid not null references ju_live.direct_conversations(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  last_read_at timestamptz not null default now(),
  primary key(conversation_id,user_id)
);

alter table ju_live.notifications add column if not exists conversation_id uuid references ju_live.direct_conversations(id) on delete cascade;
alter table ju_live.notifications drop constraint if exists notifications_notification_type_check;
alter table ju_live.notifications add constraint notifications_notification_type_check
check (notification_type = any(array['new_follower'::text,'stream_started'::text,'gift_received'::text,'direct_message'::text]));

create unique index if not exists ju_live_direct_message_unread_notification_uidx
on ju_live.notifications(user_id,conversation_id,notification_type)
where notification_type='direct_message' and conversation_id is not null and is_read=false;

alter table ju_live.direct_conversations enable row level security;
alter table ju_live.direct_messages enable row level security;
alter table ju_live.direct_message_reads enable row level security;

drop policy if exists "Users can view their direct conversations" on ju_live.direct_conversations;
create policy "Users can view their direct conversations" on ju_live.direct_conversations
for select to authenticated using ((select auth.uid())=user_one_id or (select auth.uid())=user_two_id);
drop policy if exists "Users can start direct conversations" on ju_live.direct_conversations;
create policy "Users can start direct conversations" on ju_live.direct_conversations
for insert to authenticated with check (created_by=(select auth.uid()) and ((select auth.uid())=user_one_id or (select auth.uid())=user_two_id));

drop policy if exists "Participants can read direct messages" on ju_live.direct_messages;
create policy "Participants can read direct messages" on ju_live.direct_messages
for select to authenticated using (exists(select 1 from ju_live.direct_conversations c where c.id=direct_messages.conversation_id and ((select auth.uid())=c.user_one_id or (select auth.uid())=c.user_two_id)));
drop policy if exists "Participants can send direct messages" on ju_live.direct_messages;
create policy "Participants can send direct messages" on ju_live.direct_messages
for insert to authenticated with check (sender_id=(select auth.uid()) and exists(select 1 from ju_live.direct_conversations c where c.id=direct_messages.conversation_id and ((select auth.uid())=c.user_one_id or (select auth.uid())=c.user_two_id)));

drop policy if exists "Users can view their own message read state" on ju_live.direct_message_reads;
create policy "Users can view their own message read state" on ju_live.direct_message_reads
for select to authenticated using (user_id=(select auth.uid()) and exists(select 1 from ju_live.direct_conversations c where c.id=direct_message_reads.conversation_id and ((select auth.uid())=c.user_one_id or (select auth.uid())=c.user_two_id)));
drop policy if exists "Users can create their own message read state" on ju_live.direct_message_reads;
create policy "Users can create their own message read state" on ju_live.direct_message_reads
for insert to authenticated with check (user_id=(select auth.uid()) and exists(select 1 from ju_live.direct_conversations c where c.id=direct_message_reads.conversation_id and ((select auth.uid())=c.user_one_id or (select auth.uid())=c.user_two_id)));
drop policy if exists "Users can update their own message read state" on ju_live.direct_message_reads;
create policy "Users can update their own message read state" on ju_live.direct_message_reads
for update to authenticated using (user_id=(select auth.uid())) with check (user_id=(select auth.uid()));

grant usage on schema ju_live to authenticated;
grant select,insert on ju_live.direct_conversations to authenticated;
grant select,insert on ju_live.direct_messages to authenticated;
grant select,insert,update on ju_live.direct_message_reads to authenticated;

create or replace function ju_live.bump_direct_conversation_last_message()
returns trigger language plpgsql security definer set search_path=''
as $$
begin
  update ju_live.direct_conversations set last_message_at=new.created_at where id=new.conversation_id;
  return new;
end;
$$;
revoke all on function ju_live.bump_direct_conversation_last_message() from public,anon,authenticated;
drop trigger if exists direct_message_bump_conversation on ju_live.direct_messages;
create trigger direct_message_bump_conversation after insert on ju_live.direct_messages
for each row execute function ju_live.bump_direct_conversation_last_message();

create or replace function ju_live.notify_direct_message_recipient()
returns trigger language plpgsql security definer set search_path=''
as $$
declare recipient uuid;
begin
  select case when c.user_one_id=new.sender_id then c.user_two_id else c.user_one_id end
  into recipient from ju_live.direct_conversations c where c.id=new.conversation_id;
  if recipient is not null then
    insert into ju_live.notifications(user_id,actor_id,notification_type,stream_id,conversation_id,is_read)
    values(recipient,new.sender_id,'direct_message',null,new.conversation_id,false)
    on conflict do nothing;
  end if;
  return new;
end;
$$;
revoke all on function ju_live.notify_direct_message_recipient() from public,anon,authenticated;
drop trigger if exists direct_message_notification on ju_live.direct_messages;
create trigger direct_message_notification after insert on ju_live.direct_messages
for each row execute function ju_live.notify_direct_message_recipient();

do $$
begin
  if not exists(select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='ju_live' and tablename='direct_messages') then
    alter publication supabase_realtime add table ju_live.direct_messages;
  end if;
end $$;

-- Private conversation attachments
alter table ju_live.direct_messages alter column body drop not null;
alter table ju_live.direct_messages add column if not exists attachment_path text;
alter table ju_live.direct_messages add column if not exists attachment_name text;
alter table ju_live.direct_messages add column if not exists attachment_mime text;
alter table ju_live.direct_messages add column if not exists attachment_size bigint;
alter table ju_live.direct_messages drop constraint if exists direct_messages_body_check;
alter table ju_live.direct_messages add constraint direct_messages_content_check check (
  (body is not null and char_length(btrim(body)) between 1 and 2000 and attachment_path is null)
  or
  (body is null and attachment_path is not null and attachment_name is not null and attachment_mime is not null and attachment_size between 1 and 26214400)
  or
  (body is not null and char_length(btrim(body)) between 1 and 2000 and attachment_path is not null and attachment_name is not null and attachment_mime is not null and attachment_size between 1 and 26214400)
);
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values ('ju-live-message-files','ju-live-message-files',false,26214400,
array['image/jpeg','image/png','image/gif','image/webp','image/heic','image/heif','video/mp4','video/webm','video/quicktime','application/pdf','text/plain','application/msword','application/vnd.openxmlformats-officedocument.wordprocessingml.document','application/vnd.ms-powerpoint','application/vnd.openxmlformats-officedocument.presentationml.presentation','application/vnd.ms-excel','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'])
on conflict (id) do update set public=false,file_size_limit=26214400,allowed_mime_types=excluded.allowed_mime_types;
drop policy if exists "JU Live conversation members can view attachments" on storage.objects;
create policy "JU Live conversation members can view attachments" on storage.objects
for select to authenticated using (
 bucket_id='ju-live-message-files'
 and exists (select 1 from ju_live.direct_conversations c where c.id::text=(storage.foldername(name))[1]
 and ((select auth.uid())=c.user_one_id or (select auth.uid())=c.user_two_id))
);
drop policy if exists "JU Live members can upload their attachments" on storage.objects;
create policy "JU Live members can upload their attachments" on storage.objects
for insert to authenticated with check (
 bucket_id='ju-live-message-files' and (storage.foldername(name))[2]=(select auth.uid())::text
 and exists (select 1 from ju_live.direct_conversations c where c.id::text=(storage.foldername(name))[1]
 and ((select auth.uid())=c.user_one_id or (select auth.uid())=c.user_two_id))
);
drop policy if exists "JU Live users can delete their own attachments" on storage.objects;
create policy "JU Live users can delete their own attachments" on storage.objects
for delete to authenticated using (bucket_id='ju-live-message-files' and (storage.foldername(name))[2]=(select auth.uid())::text);


-- Private one-to-one audio and video calls
create table if not exists ju_live.call_sessions (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references ju_live.direct_conversations(id) on delete cascade,
  caller_id uuid not null references auth.users(id) on delete cascade,
  callee_id uuid not null references auth.users(id) on delete cascade,
  room_name text not null unique,
  call_type text not null check (call_type in ('audio','video')),
  status text not null default 'ringing' check (status in ('ringing','accepted','rejected','ended','missed')),
  created_at timestamptz not null default now(),
  answered_at timestamptz,
  ended_at timestamptz,
  constraint call_sessions_distinct_users check (caller_id <> callee_id)
);
create index if not exists call_sessions_callee_status_idx on ju_live.call_sessions(callee_id,status,created_at desc);
create index if not exists call_sessions_caller_created_idx on ju_live.call_sessions(caller_id,created_at desc);
alter table ju_live.call_sessions enable row level security;
drop policy if exists "Call participants can view their calls" on ju_live.call_sessions;
create policy "Call participants can view their calls" on ju_live.call_sessions
for select to authenticated using ((select auth.uid())=caller_id or (select auth.uid())=callee_id);
revoke all on ju_live.call_sessions from anon, authenticated;
grant select on ju_live.call_sessions to authenticated;
do $$
begin
 if not exists(select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='ju_live' and tablename='call_sessions') then
   alter publication supabase_realtime add table ju_live.call_sessions;
 end if;
end $$;
