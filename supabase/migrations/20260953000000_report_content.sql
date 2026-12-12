-- Wanderlens — report spots, comments, messages and AI suggestions
--
-- reports (20260904000000_chat_phase2.sql) only took users, messages and
-- conversations, and the app only ever offered "report this person". Google
-- Play expects in-app reporting for user content and for AI output.
--
-- - New target types: spot, comment, ai_trail, ai_caption. AI output isn't
--   stored anywhere, so those have no target_id; the text goes in details.
-- - Each report keeps a copy of what was reported (snapshot) and who posted
--   it (reported_user_id), read by the server. Deleting the content doesn't
--   make the report useless, and a reporter can't invent what someone said.
-- - Reports are only created through report_content(), which checks the
--   reporter can actually see the target and caps reports per day.
--
-- Reviewing: there's no admin screen. Open reports are read in the Supabase
-- dashboard, then marked 'reviewed' or 'dismissed' in the status column.

begin;

alter table public.reports alter column target_id drop not null;
alter table public.reports
  add column if not exists reported_user_id uuid references public.profiles(id) on delete set null,
  add column if not exists snapshot text;

alter table public.reports drop constraint if exists reports_target_type_check;
alter table public.reports add constraint reports_target_type_check
  check (target_type in ('user', 'message', 'conversation', 'spot', 'comment', 'ai_trail', 'ai_caption'));

alter table public.reports drop constraint if exists reports_target_present;
alter table public.reports add constraint reports_target_present check (
  case when target_type in ('ai_trail', 'ai_caption') then target_id is null and details is not null
       else target_id is not null end
) not valid;

create index if not exists reports_open_idx on public.reports (created_at desc) where status = 'open';

-- Only report_content() creates reports now.
drop policy if exists "users can file a report" on public.reports;
revoke insert, update, delete on public.reports from anon, authenticated;

-- Same signature as before, so installed versions of the app keep working.
create or replace function public.report_content(p_target_type text, p_target_id uuid, p_reason text, p_details text default null)
returns void
language plpgsql security definer set search_path = public
as $$
declare
  v_me uuid := auth.uid();
  v_owner uuid;
  v_snapshot text;
  v_found boolean := true;
begin
  if v_me is null then
    raise exception 'not authenticated' using errcode = '28000';
  end if;
  if p_reason is null or p_reason not in ('spam', 'harassment', 'inappropriate_content', 'not_their_photo',
                                          'unsafe_or_private', 'inaccurate', 'other') then
    raise exception 'unknown report reason' using errcode = '22023';
  end if;

  if p_target_type = 'user' then
    select p.id, concat_ws(E'\n', p.username, p.full_name, p.bio) into v_owner, v_snapshot
    from profiles p where p.id = p_target_id;
    v_found := found;
  elsif p_target_type = 'spot' then
    select s.created_by, concat_ws(E'\n', s.title, s.description, s.photo_url) into v_owner, v_snapshot
    from spots s where s.id = p_target_id;
    v_found := found;
  elsif p_target_type = 'comment' then
    select c.user_id, c.content into v_owner, v_snapshot
    from spot_comments c where c.id = p_target_id;
    v_found := found;
  elsif p_target_type = 'message' then
    -- Only someone in the chat can report (and so confirm the existence of) a message.
    select m.sender_id, concat_ws(E'\n', '[' || m.message_type || ']', m.content, m.file_name, m.media_path)
      into v_owner, v_snapshot
    from messages m
    where m.id = p_target_id and public.is_conversation_member(m.conversation_id);
    v_found := found;
  elsif p_target_type = 'conversation' then
    select null, concat_ws(E'\n', c.name, c.description, c.avatar_url) into v_owner, v_snapshot
    from conversations c
    where c.id = p_target_id and public.is_conversation_member(c.id);
    v_found := found;
  elsif p_target_type in ('ai_trail', 'ai_caption') then
    if p_target_id is not null or coalesce(trim(p_details), '') = '' then
      raise exception 'an AI report needs the suggestion text' using errcode = '22023';
    end if;
  else
    raise exception 'unknown report type' using errcode = '22023';
  end if;

  if not v_found then
    raise exception 'That isn''t there any more.';
  end if;
  if v_owner = v_me then
    raise exception 'You can''t report your own content.';
  end if;

  -- Reporting the same thing again while it's still open changes nothing.
  if p_target_id is not null and exists (
    select 1 from reports r
    where r.reporter_id = v_me and r.target_type = p_target_type and r.target_id = p_target_id and r.status = 'open'
  ) then
    return;
  end if;

  if (select count(*) from reports r where r.reporter_id = v_me and r.created_at > now() - interval '24 hours') >= 30 then
    raise exception 'You''ve sent a lot of reports today. Try again tomorrow.';
  end if;

  insert into reports (reporter_id, target_type, target_id, reason, details, reported_user_id, snapshot)
  values (v_me, p_target_type, p_target_id, p_reason, left(p_details, 1000), v_owner, left(v_snapshot, 5000));
end;
$$;
revoke execute on function public.report_content(text, uuid, text, text) from public, anon;
grant execute on function public.report_content(text, uuid, text, text) to authenticated;

commit;
