-- Wanderlens — Feed posts show where the photo was taken
--
-- explore_spots (the Feed) gains one output column, place_label: the spot's
-- own place name, else its locality, else the older free-text
-- location_label. The Feed card shows it under the creator's name, because
-- for a travel-photography app "where" matters more than the genre tag.
--
-- Postgres can't change a function's return columns in place, so the
-- function is dropped and recreated (CLAUDE.md / .claude/rules/supabase.md
-- gotcha). Everything else is identical to
-- 20260940000000_explore_and_likers.sql: same arguments, sorting, filters,
-- blocks, SECURITY INVOKER, and the same grants re-applied at the end.
--
-- Safe to run more than once.

drop function if exists public.explore_spots(text, text, text, text, double precision, double precision, int);

create or replace function public.explore_spots(
  p_sort text default 'recent',
  p_genre text default null,
  p_time text default null,
  p_window text default 'all',
  p_lat double precision default null,
  p_lng double precision default null,
  p_limit int default 30
)
returns table (
  id uuid, title text, genre text, photo_url text, created_by uuid,
  creator_username text, creator_name text, creator_avatar text, creator_deleted boolean,
  like_count int, comment_count int, created_at timestamptz, distance_m double precision,
  place_label text
)
language plpgsql
stable
-- `extensions` too: on newer Supabase projects PostGIS (ST_*, geography)
-- lives there, and a path of only `public` would hide it.
set search_path = public, extensions
as $$
-- The OUT columns (id, title, created_at, …) share names with table columns;
-- every reference below is table-qualified, and this settles any leftover
-- ambiguity in favour of the column.
#variable_conflict use_column
declare
  v_me uuid := auth.uid();
  v_since timestamptz;
  v_origin geography;
  v_genres text[];
  v_blocked uuid[];
begin
  if v_me is null then
    raise exception 'explore_spots: sign in required' using errcode = '42501';
  end if;
  if p_sort is null or p_sort not in ('recent', 'nearby', 'liked', 'discussed', 'for_you') then
    raise exception 'explore_spots: unknown sort %', p_sort using errcode = '22023';
  end if;
  if p_window is null or p_window not in ('week', 'month', 'all') then
    raise exception 'explore_spots: unknown window %', p_window using errcode = '22023';
  end if;

  if p_sort in ('liked', 'discussed') then
    v_since := case p_window when 'week' then now() - interval '7 days'
                             when 'month' then now() - interval '30 days'
                             else null end;
  end if;

  if p_sort = 'nearby' then
    if p_lat is null or p_lng is null then
      return;
    end if;
    v_origin := ST_SetSRID(ST_MakePoint(p_lng, p_lat), 4326)::geography;
  end if;

  v_blocked := public.my_blocked_ids();

  if p_sort = 'for_you' then
    select coalesce(pr.photography_genres, '{}') into v_genres from profiles pr where pr.id = v_me;
  end if;

  return query
  with likes as (
    select l.spot_id, count(*)::int as n from spot_likes l group by l.spot_id
  ),
  comments as (
    select c.spot_id, count(*)::int as n from spot_comments c group by c.spot_id
  ),
  my_connections as (
    select case when cn.requester_id = v_me then cn.recipient_id else cn.requester_id end as other_id
    from connections cn
    where cn.status = 'accepted' and (cn.requester_id = v_me or cn.recipient_id = v_me)
  ),
  base as (
    select
      s.id, s.title, s.genre::text as genre, s.photo_url, s.created_by,
      p.username, p.full_name, p.avatar_url, (p.deleted_at is not null) as is_deleted,
      coalesce(lk.n, 0) as likes_n, coalesce(cm.n, 0) as comments_n, s.created_at,
      case when v_origin is not null then ST_Distance(s.location, v_origin) end as dist,
      (s.created_by in (select other_id from my_connections)) as from_connection,
      -- Most specific human-readable place first; blanks count as missing.
      coalesce(nullif(trim(s.place_name::text), ''), nullif(trim(s.place_locality::text), ''), nullif(trim(s.location_label::text), '')) as place
    from spots s
    left join profiles p on p.id = s.created_by
    left join likes lk on lk.spot_id = s.id
    left join comments cm on cm.spot_id = s.id
    where (p_genre is null or s.genre = p_genre)
      and (p_time is null or s.time_of_day = p_time)
      and (v_since is null or s.created_at >= v_since)
      and (v_origin is null or ST_DWithin(s.location, v_origin, 100000))
      and (s.created_by is null or s.created_by <> all(v_blocked))
      and (p_sort <> 'for_you' or s.created_by is distinct from v_me)
  )
  -- ::text casts: RETURN QUERY needs exact type matches, and these legacy
  -- columns' declared types (text vs varchar) aren't visible in the repo.
  select
    b.id, b.title::text, b.genre, b.photo_url::text, b.created_by,
    b.username::text, b.full_name::text, b.avatar_url::text, coalesce(b.is_deleted, false),
    b.likes_n, b.comments_n, b.created_at, b.dist,
    b.place::text
  from base b
  order by
    case when p_sort = 'nearby' then b.dist end asc nulls last,
    case when p_sort = 'liked' then b.likes_n end desc nulls last,
    case when p_sort = 'discussed' then b.comments_n end desc nulls last,
    case when p_sort = 'for_you' then
        3 * (case when b.genre = any(v_genres) then 1 else 0 end)
      + 4 * (case when b.from_connection then 1 else 0 end)
      + ln(1 + b.likes_n + 2 * b.comments_n)
      + 5 * exp(-extract(epoch from (now() - b.created_at)) / 86400.0 / 7)
    end desc nulls last,
    b.created_at desc
  limit least(greatest(p_limit, 1), 50);
end;
$$;

-- Same access as before: signed-in users only.
revoke execute on function public.explore_spots(text, text, text, text, double precision, double precision, int) from public, anon;
grant execute on function public.explore_spots(text, text, text, text, double precision, double precision, int) to authenticated;
