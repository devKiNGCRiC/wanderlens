-- Wanderlens — pre-launch security hardening
--
-- From the December 2026 security audit, checked against the live policies.
-- Runs as one transaction: if any step fails, nothing changes. Safe to re-run.
--
--  1. Community tables readable by signed-in users only. Repeats the policies
--     from 20260945000000, which had never been applied live. Don't re-run
--     that file: it would undo the username rules in 20260948000000 and here.
--  2. Connections: a request always starts 'pending', never between blocked
--     people. A caller could insert one as 'accepted' and fake a connection.
--  3. Blocking also stops comments and likes, hides people in Discover and
--     comments, and ends an existing connection.
--  4. Group adds need consent, and a declined request can't come back as an
--     accepted chat.
--  5. Profile and group photos must be files in this project's storage. An
--     outside URL made every viewer's app contact that server, leaking IPs.
--  6. Storage: size/type limits, no public file listing, and users can delete
--     their own profile photos (account deletion silently couldn't).
--  7. Usernames: allowed characters, length, reserved names, case-insensitive.
--  8. Maximum text lengths, so one huge row can't break other people's app.

begin;

-- The trigger functions below read other people's rows on purpose, which
-- relies on the owner bypassing RLS (true for Supabase's postgres role).
do $$
begin
  if not exists (select 1 from pg_roles where rolname = current_user and (rolbypassrls or rolsuper)) then
    raise exception 'Run this as the postgres role (the Supabase SQL editor default).';
  end if;
end $$;

-- ------------------------------------------------------------------
-- 1. Signed-in reads only
-- ------------------------------------------------------------------
drop policy if exists "Profiles are viewable by everyone" on public.profiles;
drop policy if exists "signed-in users can read profiles" on public.profiles;
create policy "signed-in users can read profiles" on public.profiles
  for select to authenticated using (true);

drop policy if exists "Spots are viewable by everyone" on public.spots;
drop policy if exists "signed-in users can read spots" on public.spots;
create policy "signed-in users can read spots" on public.spots
  for select to authenticated using (true);

drop policy if exists "Comment likes are viewable by everyone" on public.comment_likes;
drop policy if exists "signed-in users can read comment likes" on public.comment_likes;
create policy "signed-in users can read comment likes" on public.comment_likes
  for select to authenticated using (true);

drop policy if exists "Likes are viewable by everyone" on public.spot_likes;
drop policy if exists "Comments are viewable by everyone" on public.spot_comments;

-- ------------------------------------------------------------------
-- 2. Connections
-- ------------------------------------------------------------------
create or replace function public.guard_connection_insert()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.status is distinct from 'pending' then
    raise exception 'a connection request must start as pending' using errcode = '42501';
  end if;
  if new.requester_id = new.recipient_id then
    raise exception 'You can''t connect with yourself.';
  end if;
  if public.is_blocked(new.requester_id, new.recipient_id) then
    raise exception 'You can''t connect with this person.';
  end if;
  -- They already asked you (or you're connected): answer that one instead.
  if exists (
    select 1 from connections c
    where c.requester_id = new.recipient_id and c.recipient_id = new.requester_id
      and c.status in ('pending', 'accepted')
  ) then
    raise exception 'You already have a request or connection with this person.';
  end if;
  return new;
end;
$$;

drop trigger if exists connections_guard_insert on public.connections;
create trigger connections_guard_insert
  before insert on public.connections
  for each row execute function public.guard_connection_insert();

-- Internal helper: it answers about any two people, so it isn't callable
-- through the API.
create or replace function public.are_connected(p_user_a uuid, p_user_b uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from connections
    where status = 'accepted'
      and ((requester_id = p_user_a and recipient_id = p_user_b)
        or (requester_id = p_user_b and recipient_id = p_user_a))
  );
$$;
revoke execute on function public.are_connected(uuid, uuid) from public, anon, authenticated;

-- ------------------------------------------------------------------
-- 3. Blocking
-- ------------------------------------------------------------------
-- Blocking someone ends the connection (unblocking doesn't restore it).
create or replace function public.end_connection_on_block()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  delete from connections
  where (requester_id = new.blocker_id and recipient_id = new.blocked_id)
     or (requester_id = new.blocked_id and recipient_id = new.blocker_id);
  return new;
end;
$$;

drop trigger if exists blocked_users_end_connection on public.blocked_users;
create trigger blocked_users_end_connection
  after insert on public.blocked_users
  for each row execute function public.end_connection_on_block();

-- No commenting on, or liking, the posts of someone who blocked you (or who
-- you blocked). Replies are also checked against the parent's author.
create or replace function public.guard_spot_comment()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_owner uuid;
  v_parent_author uuid;
  v_parent_spot uuid;
begin
  if tg_op = 'UPDATE' then
    if new.spot_id is distinct from old.spot_id or new.user_id is distinct from old.user_id then
      raise exception 'a comment can''t be moved' using errcode = '42501';
    end if;
    return new;
  end if;

  select created_by into v_owner from spots where id = new.spot_id;
  if v_owner is not null and public.is_blocked(new.user_id, v_owner) then
    raise exception 'You can''t comment on this spot.';
  end if;

  if new.parent_comment_id is not null then
    select user_id, spot_id into v_parent_author, v_parent_spot
    from spot_comments where id = new.parent_comment_id;
    if v_parent_spot is distinct from new.spot_id then
      raise exception 'That comment is no longer there.';
    end if;
    if v_parent_author is not null and public.is_blocked(new.user_id, v_parent_author) then
      raise exception 'You can''t reply to this comment.';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists spot_comments_guard on public.spot_comments;
create trigger spot_comments_guard
  before insert or update on public.spot_comments
  for each row execute function public.guard_spot_comment();

create or replace function public.guard_spot_like()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_owner uuid;
begin
  select created_by into v_owner from spots where id = new.spot_id;
  if v_owner is not null and public.is_blocked(new.user_id, v_owner) then
    raise exception 'You can''t like this spot.';
  end if;
  return new;
end;
$$;

drop trigger if exists spot_likes_guard on public.spot_likes;
create trigger spot_likes_guard
  before insert on public.spot_likes
  for each row execute function public.guard_spot_like();

create or replace function public.guard_comment_like()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_author uuid;
begin
  select user_id into v_author from spot_comments where id = new.comment_id;
  if v_author is not null and public.is_blocked(new.user_id, v_author) then
    raise exception 'You can''t like this comment.';
  end if;
  return new;
end;
$$;

drop trigger if exists comment_likes_guard on public.comment_likes;
create trigger comment_likes_guard
  before insert on public.comment_likes
  for each row execute function public.guard_comment_like();

-- Live definitions (2026-12-12), same signature and columns, plus the
-- blocked filter. discover_people also skips deleted accounts now.
create or replace function public.discover_people(search_genre text default null::text)
returns table(id uuid, username text, full_name text, avatar_url text, user_type text, photography_genres text[], home_city text, connection_status text, is_requester boolean, connection_id uuid, latest_photo_url text, latest_spot_id uuid)
language sql
stable
as $function$
  select
    p.id, p.username, p.full_name, p.avatar_url, p.user_type, p.photography_genres, p.home_city,
    coalesce(c.status, 'none') as connection_status,
    coalesce(c.requester_id = auth.uid(), false) as is_requester,
    c.id as connection_id,
    latest.photo_url as latest_photo_url,
    latest.id as latest_spot_id
  from public.profiles p
  left join lateral (
    select id, status, requester_id from public.connections c
    where (c.requester_id = auth.uid() and c.recipient_id = p.id)
       or (c.requester_id = p.id and c.recipient_id = auth.uid())
    limit 1
  ) c on true
  left join lateral (
    select id, photo_url from public.spots s where s.created_by = p.id order by s.created_at desc limit 1
  ) latest on true
  where p.id != auth.uid()
    and p.deleted_at is null
    and p.id <> all((select public.my_blocked_ids())::uuid[])
    and coalesce(c.status, 'none') != 'accepted'
    and (search_genre is null or search_genre = any(p.photography_genres))
  order by p.created_at desc
  limit 50;
$function$;

create or replace function public.get_spot_comments(spot_id_param uuid)
returns table(id uuid, content text, user_id uuid, parent_comment_id uuid, created_at timestamp with time zone, username text, full_name text, avatar_url text, like_count bigint, liked_by_me boolean)
language sql
stable
as $function$
  select
    c.id, c.content, c.user_id, c.parent_comment_id, c.created_at,
    p.username, p.full_name, p.avatar_url,
    (select count(*) from public.comment_likes cl where cl.comment_id = c.id) as like_count,
    exists(select 1 from public.comment_likes cl2 where cl2.comment_id = c.id and cl2.user_id = auth.uid()) as liked_by_me
  from public.spot_comments c
  left join public.profiles p on p.id = c.user_id
  where c.spot_id = spot_id_param
    and (c.user_id is null or c.user_id <> all((select public.my_blocked_ids())::uuid[]))
  order by c.created_at asc;
$function$;

revoke execute on function public.discover_people(text) from public, anon;
grant execute on function public.discover_people(text) to authenticated;
revoke execute on function public.get_spot_comments(uuid) from public, anon;
grant execute on function public.get_spot_comments(uuid) to authenticated;

-- ------------------------------------------------------------------
-- 4. Group consent and declined requests
-- ------------------------------------------------------------------
-- People you're connected with join directly, as before. Anyone else gets
-- the group under Requests and has to accept it.
create or replace function public.create_group_conversation(p_name text, p_member_ids uuid[])
returns uuid
language plpgsql security definer set search_path = public
as $$
declare
  v_me uuid := auth.uid();
  v_conversation_id uuid;
begin
  if v_me is null then raise exception 'not authenticated'; end if;
  if p_name is null or length(trim(p_name)) = 0 then raise exception 'group name required'; end if;
  if coalesce(cardinality(p_member_ids), 0) > 100 then
    raise exception 'You can add up to 100 people at a time.';
  end if;

  insert into conversations (is_group, name) values (true, trim(p_name))
  returning id into v_conversation_id;

  insert into conversation_members (conversation_id, user_id, role, status)
  values (v_conversation_id, v_me, 'admin', 'accepted');

  insert into conversation_members (conversation_id, user_id, role, status)
  select v_conversation_id, p.id, 'member',
         case when public.are_connected(v_me, p.id) then 'accepted' else 'request' end
  from profiles p
  where p.id = any(p_member_ids)
    and p.id <> v_me
    and p.deleted_at is null
    and not public.is_blocked(v_me, p.id);

  return v_conversation_id;
end;
$$;

create or replace function public.add_group_members(p_conversation_id uuid, p_member_ids uuid[])
returns void
language plpgsql security definer set search_path = public
as $$
declare
  v_me uuid := auth.uid();
begin
  if not public.is_group_admin(p_conversation_id, v_me) then
    raise exception 'only admins can add members';
  end if;
  if coalesce(cardinality(p_member_ids), 0) > 100 then
    raise exception 'You can add up to 100 people at a time.';
  end if;

  insert into conversation_members as cm (conversation_id, user_id, role, status)
  select p_conversation_id, p.id, 'member',
         case when public.are_connected(v_me, p.id) then 'accepted' else 'request' end
  from profiles p
  where p.id = any(p_member_ids)
    and p.id <> v_me
    and p.deleted_at is null
    and not public.is_blocked(v_me, p.id)
  -- Someone who left is re-invited; current members are untouched.
  on conflict (conversation_id, user_id) do update
    set status = excluded.status
    where cm.status = 'left';
end;
$$;

-- Declining a group invite removes you from the group, so its next message
-- can't bring it back. Declining a 1:1 request still just hides it.
create or replace function public.decline_conversation_request(p_conversation_id uuid)
returns void
language plpgsql security definer set search_path = public
as $$
begin
  if exists (select 1 from conversations where id = p_conversation_id and is_group) then
    delete from conversation_members
    where conversation_id = p_conversation_id and user_id = auth.uid() and status = 'request';
  else
    update conversation_members
    set status = 'left'
    where conversation_id = p_conversation_id and user_id = auth.uid() and status = 'request';
  end if;
end;
$$;

-- A new message brings back a chat someone had deleted. It used to return as
-- 'accepted' for everyone, so a declined stranger only had to write again to
-- land in the inbox. Now that needs a message you sent in this chat before,
-- or (in a 1:1) a connection with the sender; otherwise it's a request.
create or replace function public.handle_new_message()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  -- Replying to a request accepts it.
  update conversation_members
  set status = 'accepted'
  where conversation_id = new.conversation_id
    and user_id = new.sender_id
    and status = 'request';

  update conversation_members cm
  set status = case
    when exists (
      select 1 from messages m
      where m.conversation_id = cm.conversation_id and m.sender_id = cm.user_id
    ) then 'accepted'
    when public.are_connected(cm.user_id, new.sender_id)
      and not (select c.is_group from conversations c where c.id = cm.conversation_id) then 'accepted'
    else 'request'
  end
  where cm.conversation_id = new.conversation_id
    and cm.status = 'left'
    -- A deleted account stays out for good.
    and not exists (select 1 from profiles p where p.id = cm.user_id and p.deleted_at is not null);
  return new;
end;
$$;

-- A reply must quote a message from the same chat. get_conversation_messages
-- shows the quoted text, so quoting across chats could expose a message to
-- people who aren't in that chat.
create or replace function public.guard_message_reply()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.reply_to_id is not null and not exists (
    select 1 from messages m
    where m.id = new.reply_to_id and m.conversation_id = new.conversation_id
  ) then
    raise exception 'That message is no longer there.';
  end if;
  return new;
end;
$$;

drop trigger if exists messages_guard_reply on public.messages;
create trigger messages_guard_reply
  before insert on public.messages
  for each row execute function public.guard_message_reply();

-- ------------------------------------------------------------------
-- 5. Profile and group photo URLs
-- ------------------------------------------------------------------
-- 20260941000000 learns the project's base URL from spot photos. Stop rather
-- than guess if it isn't there: the check below can't work without it.
insert into public.app_settings (key, value)
select 'storage_base_url', base
from (
  select substring(photo_url from '^(https://[^/]+)/storage/v1/object/public/spot-photos/') as base, count(*) as n
  from public.spots
  where photo_url is not null
  group by 1
) t
where base is not null
order by n desc
limit 1
on conflict (key) do nothing;

do $$
begin
  if not exists (select 1 from public.app_settings where key = 'storage_base_url') then
    raise exception 'app_settings.storage_base_url is missing. Add it (https://<project-ref>.supabase.co) and run this again.';
  end if;
end $$;

-- True when `p_url` is this project's public URL for an existing file in
-- folder `p_folder` of `p_bucket`. NULL (no photo) is allowed.
create or replace function public.is_own_media_url(p_url text, p_bucket text, p_folder uuid)
returns boolean
language plpgsql
stable
security definer
set search_path = public, storage
as $$
declare
  v_prefix text;
begin
  if p_url is null then
    return true;
  end if;
  select value || '/storage/v1/object/public/' || p_bucket || '/' || p_folder::text || '/'
    into v_prefix
  from app_settings where key = 'storage_base_url';
  if v_prefix is null or not starts_with(p_url, v_prefix) then
    return false;
  end if;
  return exists (
    select 1 from storage.objects o
    where o.bucket_id = p_bucket
      and o.name = p_folder::text || '/' || substr(p_url, length(v_prefix) + 1)
  );
end;
$$;
revoke execute on function public.is_own_media_url(text, text, uuid) from public, anon, authenticated;

-- Only checks a URL being set or changed, so existing profiles can still save.
create or replace function public.guard_profile_media()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if (tg_op = 'INSERT' or new.avatar_url is distinct from old.avatar_url)
     and not public.is_own_media_url(new.avatar_url, 'profile-media', new.id) then
    raise exception 'avatar_url must be your own upload' using errcode = '22023';
  end if;
  if (tg_op = 'INSERT' or new.banner_url is distinct from old.banner_url)
     and not public.is_own_media_url(new.banner_url, 'profile-media', new.id) then
    raise exception 'banner_url must be your own upload' using errcode = '22023';
  end if;
  return new;
end;
$$;

drop trigger if exists profiles_guard_media on public.profiles;
create trigger profiles_guard_media
  before insert or update of avatar_url, banner_url on public.profiles
  for each row execute function public.guard_profile_media();

create or replace function public.set_group_avatar(p_conversation_id uuid, p_avatar_url text)
returns void
language plpgsql security definer set search_path = public
as $$
begin
  if not public.is_group_admin(p_conversation_id, auth.uid()) then
    raise exception 'only admins can change the group photo';
  end if;
  if not public.is_own_media_url(p_avatar_url, 'group-media', p_conversation_id) then
    raise exception 'the group photo must be an uploaded file' using errcode = '22023';
  end if;
  update conversations set avatar_url = p_avatar_url where id = p_conversation_id and is_group = true;
end;
$$;

-- ------------------------------------------------------------------
-- 6. Storage
-- ------------------------------------------------------------------
-- The app only ever uploads JPEGs to these three. Chat accepts any document,
-- so message-media (private, members only) gets a size limit alone.
update storage.buckets
set file_size_limit = 10485760, allowed_mime_types = array['image/jpeg']
where id in ('spot-photos', 'profile-media', 'group-media');
update storage.buckets set file_size_limit = 52428800 where id = 'message-media';

-- Public links don't use these policies, so photos keep loading. What goes
-- away is listing every file in a bucket. Owners keep read access to their
-- own folder, which replacing and deleting a file needs.
drop policy if exists "Spot photos are publicly viewable" on storage.objects;
drop policy if exists "owners can read their spot photo files" on storage.objects;
create policy "owners can read their spot photo files" on storage.objects
  for select to authenticated
  using (bucket_id = 'spot-photos' and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists "Profile media is publicly viewable" on storage.objects;
drop policy if exists "owners can read their profile media files" on storage.objects;
create policy "owners can read their profile media files" on storage.objects
  for select to authenticated
  using (bucket_id = 'profile-media' and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists "anyone can view group photos" on storage.objects;
drop policy if exists "group admins can read group photo files" on storage.objects;
create policy "group admins can read group photo files" on storage.objects
  for select to authenticated
  using (bucket_id = 'group-media' and public.is_group_admin(((storage.foldername(name))[1])::uuid, auth.uid()));

-- Missing until now, so delete-account's photo removal did nothing.
drop policy if exists "owners can delete their profile media" on storage.objects;
create policy "owners can delete their profile media" on storage.objects
  for delete to authenticated
  using (bucket_id = 'profile-media' and (storage.foldername(name))[1] = auth.uid()::text);

-- ------------------------------------------------------------------
-- 7. Usernames
-- ------------------------------------------------------------------
-- Keep in step with usernameProblem() in lib/validation.ts.
create or replace function public.is_valid_username(p_username text)
returns boolean
language sql
immutable
set search_path = public
as $$
  select coalesce(
    p_username ~ '^[a-z0-9._-]{4,30}$'
    and p_username <> all (array['admin', 'administrator', 'moderator', 'official', 'root',
                                 'staff', 'support', 'system', 'wanderlens']),
    false);
$$;

-- Same trigger as before (profiles_guard_username_length), stricter rule.
-- Existing usernames stay valid until their owner changes them.
create or replace function public.guard_username_length()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.username is not null and (tg_op = 'INSERT' or new.username is distinct from old.username) then
    if not public.is_valid_username(new.username) then
      raise exception 'That username isn''t available. Use 4 to 30 letters, numbers, dots, dashes or underscores.';
    end if;
    -- The unique index is case-sensitive; this also covers older mixed-case names.
    if exists (select 1 from profiles p where lower(p.username) = new.username and p.id <> new.id) then
      raise exception 'username already taken' using errcode = '23505';
    end if;
  end if;
  return new;
end;
$$;

create or replace function public.is_username_available(p_username text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  -- Same normalisation the signup screen applies (trim + lower case).
  select public.is_valid_username(lower(trim(p_username)))
    and not exists (select 1 from profiles where lower(username) = lower(trim(p_username)));
$$;
revoke execute on function public.is_username_available(text) from public;
grant execute on function public.is_username_available(text) to anon, authenticated;

-- Signup stored whatever username the caller sent. Now an invalid or taken
-- one becomes a placeholder the user can change, as in ensure_my_profile.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_username text := lower(trim(new.raw_user_meta_data->>'username'));
  v_full_name text := left(trim(new.raw_user_meta_data->>'full_name'), 80);
begin
  if v_username is null or not public.is_username_available(v_username) then
    v_username := 'traveler_' || substring(new.id::text, 1, 8);
  end if;
  insert into public.profiles (id, full_name, username) values (new.id, v_full_name, v_username);
  return new;
end;
$$;

create or replace function public.ensure_my_profile()
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_username text;
  v_full_name text;
begin
  if v_uid is null then
    return false;
  end if;
  if exists (select 1 from profiles where id = v_uid) then
    return false;
  end if;

  select lower(trim(u.raw_user_meta_data->>'username')), left(trim(u.raw_user_meta_data->>'full_name'), 80)
    into v_username, v_full_name
  from auth.users u
  where u.id = v_uid and u.deleted_at is null;
  if not found then
    return false;
  end if;

  if v_username is null or not public.is_username_available(v_username) then
    v_username := 'traveler_' || substring(v_uid::text, 1, 8);
  end if;

  insert into profiles (id, username, full_name)
  values (v_uid, v_username, v_full_name)
  on conflict (id) do nothing;
  return true;
end;
$$;
revoke execute on function public.ensure_my_profile() from public, anon;
grant execute on function public.ensure_my_profile() to authenticated;

-- ------------------------------------------------------------------
-- 8. Text lengths
-- ------------------------------------------------------------------
-- NOT VALID: applies to every new or edited row without failing on old ones.
-- The app's own input limits are at or below these.
alter table public.profiles drop constraint if exists profiles_text_lengths;
alter table public.profiles add constraint profiles_text_lengths check (
  coalesce(char_length(full_name), 0) <= 80
  and coalesce(char_length(bio), 0) <= 500
  and coalesce(char_length(home_city), 0) <= 120
  and coalesce(char_length(country), 0) <= 80
  and coalesce(char_length(user_type::text), 0) <= 60
  and coalesce(char_length(travel_style::text), 0) <= 60
  and coalesce(char_length(photography_genres::text), 0) <= 2000
  and coalesce(char_length(place_interests::text), 0) <= 2000
  and coalesce(char_length(trip_destinations::text), 0) <= 2000
) not valid;

alter table public.spots drop constraint if exists spots_text_lengths;
alter table public.spots add constraint spots_text_lengths check (
  coalesce(char_length(title), 0) <= 200
  and coalesce(char_length(description), 0) <= 2000
  and coalesce(char_length(best_time::text), 0) <= 120
  and coalesce(char_length(genre::text), 0) <= 60
  and coalesce(char_length(time_of_day::text), 0) <= 60
  and coalesce(char_length(location_label), 0) <= 800
) not valid;

alter table public.spot_comments drop constraint if exists spot_comments_text_length;
alter table public.spot_comments add constraint spot_comments_text_length
  check (char_length(content) <= 1000) not valid;

alter table public.messages drop constraint if exists messages_text_lengths;
alter table public.messages add constraint messages_text_lengths check (
  coalesce(char_length(content), 0) <= 4000
  and coalesce(char_length(client_generated_id), 0) <= 100
  and coalesce(char_length(file_name), 0) <= 300
  and coalesce(char_length(location_label), 0) <= 800
) not valid;

alter table public.conversations drop constraint if exists conversations_text_lengths;
alter table public.conversations add constraint conversations_text_lengths check (
  coalesce(char_length(name), 0) <= 80
  and coalesce(char_length(description), 0) <= 500
) not valid;

alter table public.notes drop constraint if exists notes_text_lengths;
alter table public.notes add constraint notes_text_lengths check (
  coalesce(char_length(title), 0) <= 200
  and coalesce(char_length(body), 0) <= 20000
) not valid;

alter table public.reports drop constraint if exists reports_text_lengths;
alter table public.reports add constraint reports_text_lengths check (
  char_length(reason) <= 60
  and coalesce(char_length(details), 0) <= 1000
) not valid;

commit;
