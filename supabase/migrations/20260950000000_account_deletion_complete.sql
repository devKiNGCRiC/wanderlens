-- Wanderlens — account deletion also removes trips and private notes
--
-- delete_own_account_data() (20260928000000_account_deletion.sql) predates
-- two later features, so a deleted account kept:
--   * its trip — profiles.trip_destinations / trip_start_date / trip_end_date
--     (20260931000000, 20260932000000): where and when the person travels;
--   * its private notes (20260936000000). notes.user_id cascades from
--     auth.users, but deletion soft-deletes the auth row, so the cascade
--     never fires.
-- Both are personal data the privacy policy promises to delete.
--
-- Same function, same signature and grants (create or replace keeps them).
-- Everything else is unchanged: spots, their photos and comments stay on
-- the map credited to "Deleted user" (the documented product decision), and
-- messages stay in the other person's chat history.

create or replace function public.delete_own_account_data()
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  uid uuid := auth.uid();
begin
  if uid is null then
    raise exception 'Not authenticated';
  end if;

  delete from public.saved_spots where user_id = uid;
  delete from public.spot_likes where user_id = uid;
  delete from public.comment_likes where user_id = uid;
  delete from public.trails where user_id = uid;
  delete from public.ai_usage where user_id = uid;
  delete from public.notifications where user_id = uid;
  delete from public.connections where requester_id = uid or recipient_id = uid;
  delete from public.blocked_users where blocker_id = uid or blocked_id = uid;
  delete from public.notes where user_id = uid;
  update public.conversation_members set status = 'left' where user_id = uid and status <> 'left';

  update public.profiles set
    username = 'deleted_user_' || substring(uid::text, 1, 8),
    full_name = 'Deleted user',
    bio = null,
    avatar_url = null,
    banner_url = null,
    user_type = null,
    photography_genres = null,
    place_interests = null,
    travel_style = null,
    home_city = null,
    country = null,
    trip_destinations = null,
    trip_start_date = null,
    trip_end_date = null,
    deleted_at = now()
  where id = uid;
end;
$$;

-- Accounts deleted before this fix: clear what they left behind.
update public.profiles
set trip_destinations = null, trip_start_date = null, trip_end_date = null
where deleted_at is not null
  and (trip_destinations is not null or trip_start_date is not null or trip_end_date is not null);

delete from public.notes n
using public.profiles p
where p.id = n.user_id and p.deleted_at is not null;
