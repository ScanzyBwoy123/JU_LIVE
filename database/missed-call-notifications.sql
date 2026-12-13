alter table ju_live.notifications drop constraint if exists notifications_notification_type_check;
alter table ju_live.notifications add constraint notifications_notification_type_check
check (notification_type = any(array['new_follower'::text,'stream_started'::text,'gift_received'::text,'direct_message'::text,'missed_call'::text]));

create or replace function ju_live.record_missed_call(p_conversation_id uuid,p_call_type text)
returns uuid
language plpgsql
security definer
set search_path=''
as $$
declare
  caller uuid := auth.uid();
  callee uuid;
  call_id uuid := gen_random_uuid();
begin
  if caller is null then
    raise exception 'Sign in is required.';
  end if;
  if p_call_type not in ('audio','video') then
    raise exception 'Choose an audio or video call.';
  end if;
  select case when c.user_one_id=caller then c.user_two_id else c.user_one_id end
    into callee
    from ju_live.direct_conversations c
    where c.id=p_conversation_id and (c.user_one_id=caller or c.user_two_id=caller);
  if callee is null then
    raise exception 'Conversation not found or access denied.';
  end if;
  insert into ju_live.call_sessions(
    id,conversation_id,caller_id,callee_id,room_name,call_type,status,ended_at
  ) values (
    call_id,p_conversation_id,caller,callee,'ju-call-'||call_id::text,p_call_type,'missed',now()
  );
  insert into ju_live.notifications(
    user_id,actor_id,notification_type,stream_id,conversation_id,is_read
  ) values (
    callee,caller,'missed_call',null,p_conversation_id,false
  );
  return call_id;
end;
$$;
revoke all on function ju_live.record_missed_call(uuid,text) from public,anon;
grant execute on function ju_live.record_missed_call(uuid,text) to authenticated;
