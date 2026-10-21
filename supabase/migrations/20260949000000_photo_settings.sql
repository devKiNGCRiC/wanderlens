-- Wanderlens — camera settings per photo, and gear tips per spot
--
-- Photographers can record how each shot was taken (ISO, shutter speed,
-- aperture, focal length, camera, lens, white balance), prefilled in the app
-- from the photo's EXIF and editable before posting, plus one free-text
-- "Gear & tips" note per spot for what EXIF can't capture (tripod, ND
-- filter, timing). All optional.
--
-- Per photo, not per spot: a spot's photos are usually different exposures
-- (a wide sunrise, a long exposure, a telephoto detail).
--
-- Only these values are stored. Uploaded files are re-encoded on the phone,
-- which strips their EXIF, including any GPS position hidden in it.

-- ------------------------------------------------------------------
-- 1. Columns
-- ------------------------------------------------------------------
alter table public.spot_photos
  add column if not exists iso int,
  add column if not exists shutter_speed text,
  add column if not exists aperture numeric(4, 1),
  add column if not exists focal_length_mm numeric(6, 1),
  add column if not exists camera text,
  add column if not exists lens text,
  add column if not exists white_balance text;

alter table public.spots add column if not exists gear_tips text;

do $$
begin
  if not exists (select 1 from pg_constraint where conrelid = 'public.spot_photos'::regclass and conname = 'spot_photos_settings_check') then
    alter table public.spot_photos add constraint spot_photos_settings_check check (
      (iso is null or iso between 1 and 409600)
      and (aperture is null or aperture between 0.5 and 64)
      and (focal_length_mm is null or focal_length_mm between 1 and 2000)
      and coalesce(char_length(shutter_speed), 0) <= 20
      and coalesce(char_length(camera), 0) <= 60
      and coalesce(char_length(lens), 0) <= 80
      and coalesce(char_length(white_balance), 0) <= 30
    );
  end if;
  if not exists (select 1 from pg_constraint where conrelid = 'public.spots'::regclass and conname = 'spots_gear_tips_length') then
    alter table public.spots add constraint spots_gear_tips_length check (coalesce(char_length(gear_tips), 0) <= 500);
  end if;
end;
$$;

-- ------------------------------------------------------------------
-- 2. "· edited" also covers gear tips (same function as
--    20260947000000_edit_spot.sql, with gear_tips added to the comparison)
-- ------------------------------------------------------------------
create or replace function public.guard_spot_edit()
returns trigger
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_origin geography;
begin
  if tg_op = 'INSERT' then
    new.edited_at := null;
    return new;
  end if;

  if new.created_by is distinct from old.created_by then
    raise exception 'a spot''s owner can''t be changed' using errcode = '42501';
  end if;

  if new.location is distinct from old.location then
    if new.location is null then
      raise exception 'a spot needs a location' using errcode = '22023';
    end if;
    select location into v_origin from spot_origins where spot_id = old.id;
    v_origin := coalesce(v_origin, old.location);
    if v_origin is not null and ST_Distance(new.location, v_origin) > 2000 then
      raise exception 'A spot can only be moved up to 2 km from where it was first posted.' using errcode = '22023';
    end if;
  end if;

  if (new.title, new.description, new.best_time, new.genre, new.time_of_day,
      new.place_name, new.place_locality, new.place_district, new.place_state,
      new.place_country, new.place_postcode, new.location_label,
      new.photo_url, new.styled_photo_url, new.photo_style, new.style_caption, new.style_caption_font,
      new.gear_tips)
     is distinct from
     (old.title, old.description, old.best_time, old.genre, old.time_of_day,
      old.place_name, old.place_locality, old.place_district, old.place_state,
      old.place_country, old.place_postcode, old.location_label,
      old.photo_url, old.styled_photo_url, old.photo_style, old.style_caption, old.style_caption_font,
      old.gear_tips)
     or new.location is distinct from old.location then
    new.edited_at := now();
  else
    new.edited_at := old.edited_at;
  end if;
  return new;
end;
$$;

-- ------------------------------------------------------------------
-- 3. save_spot_edit stores gear tips and each photo's settings
--    (same signature as 20260947000000_edit_spot.sql, so create or replace)
--
-- An app build from before this change doesn't send the new keys. Absent
-- keys therefore KEEP the stored value (gear_tips, and each photo's
-- settings matched by storage_path) instead of being cleared, so editing
-- from an old build can't wipe them. A present key with null clears it.
-- ------------------------------------------------------------------
create or replace function public.save_spot_edit(p_spot_id uuid, p_fields jsonb, p_photos jsonb)
returns text[]
language plpgsql
set search_path = public, extensions
as $$
declare
  v_count int;
  v_old text[];
  v_new text[];
  v_prev jsonb;
begin
  perform 1 from spots where id = p_spot_id and created_by = auth.uid() for update;
  if auth.uid() is null or not found then
    raise exception 'only the spot''s owner can edit it' using errcode = '42501';
  end if;

  v_count := coalesce(jsonb_array_length(p_photos), 0);
  if v_count < 1 or v_count > 10 then
    raise exception 'a spot needs between 1 and 10 photos' using errcode = '22023';
  end if;

  update spots set
    title = p_fields->>'title',
    description = p_fields->>'description',
    best_time = p_fields->>'best_time',
    genre = p_fields->>'genre',
    time_of_day = p_fields->>'time_of_day',
    location = (p_fields->>'location')::geography,
    place_name = p_fields->>'place_name',
    place_locality = p_fields->>'place_locality',
    place_district = p_fields->>'place_district',
    place_state = p_fields->>'place_state',
    place_country = p_fields->>'place_country',
    place_postcode = p_fields->>'place_postcode',
    location_label = p_fields->>'location_label',
    photo_style = p_fields->>'photo_style',
    style_caption = p_fields->>'style_caption',
    style_caption_font = p_fields->>'style_caption_font',
    gear_tips = case when p_fields ? 'gear_tips' then p_fields->>'gear_tips' else gear_tips end,
    photo_url = p_fields->>'photo_url',
    styled_photo_url = p_fields->>'styled_photo_url'
  where id = p_spot_id;

  select coalesce(array_agg(storage_path), '{}') into v_old from spot_photos where spot_id = p_spot_id;
  select array_agg(e->>'storage_path') into v_new from jsonb_array_elements(p_photos) e;
  -- Current rows keyed by storage_path, for keys an older client didn't send.
  select coalesce(jsonb_object_agg(sp.storage_path, to_jsonb(sp)), '{}') into v_prev
  from spot_photos sp where sp.spot_id = p_spot_id;

  delete from spot_photos where spot_id = p_spot_id;
  insert into spot_photos (spot_id, storage_path, position, width, height,
                           iso, shutter_speed, aperture, focal_length_mm, camera, lens, white_balance)
  select p_spot_id, e->>'storage_path', (ord - 1)::smallint, (e->>'width')::int, (e->>'height')::int,
         (case when e ? 'iso' then e->>'iso' else v_prev->(e->>'storage_path')->>'iso' end)::int,
         case when e ? 'shutter_speed' then e->>'shutter_speed' else v_prev->(e->>'storage_path')->>'shutter_speed' end,
         (case when e ? 'aperture' then e->>'aperture' else v_prev->(e->>'storage_path')->>'aperture' end)::numeric,
         (case when e ? 'focal_length_mm' then e->>'focal_length_mm' else v_prev->(e->>'storage_path')->>'focal_length_mm' end)::numeric,
         case when e ? 'camera' then e->>'camera' else v_prev->(e->>'storage_path')->>'camera' end,
         case when e ? 'lens' then e->>'lens' else v_prev->(e->>'storage_path')->>'lens' end,
         case when e ? 'white_balance' then e->>'white_balance' else v_prev->(e->>'storage_path')->>'white_balance' end
  from jsonb_array_elements(p_photos) with ordinality as t(e, ord);

  return array(select unnest(v_old) except select unnest(v_new));
end;
$$;
