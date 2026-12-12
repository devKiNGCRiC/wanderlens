/**
 * Route: /spot/[id], Spot detail screen.
 *
 * Purpose: the full page for one community photo spot, the core unit of
 * Wanderlens' crowdsourced map. Shows the hero photo, creator, title, tags,
 * description, optional live-capture geo tag (coordinates, altitude,
 * weather), like/comment/share/send/save/map actions, the viewer's private
 * notes for this spot, and a threaded (two-level) comment section. Opened
 * from the feed, map, profiles, saved lists and chat spot cards via
 * router.push('/spot/[id]'). This route is
 * registered by name in the signed-in-and-onboarded <Stack.Protected> block of app/_layout.tsx.
 *
 * How it works:
 * - load() reads the spot through the get_spot RPC (a Postgres function the
 *   app calls by name, which returns the spot joined with its creator) plus
 *   a plain spots select for columns get_spot doesn't return.
 * - Like count, whether I liked / saved it, and my notes come from the
 *   spot_likes, saved_spots and notes tables; comments come from the
 *   get_spot_comments RPC (includes like counts and liked_by_me).
 * - Writes (like, save, comment, edit/delete comment, delete spot) go
 *   straight to tables, following the repo's "reads via RPC, writes via
 *   tables" split. After a comment change the screen calls load() again.
 * - Comments arrive as one flat list; groupComments() nests replies under
 *   their top-level parent for rendering.
 *
 * Why:
 * - useFocusEffect re-fetches whenever the screen regains focus, so coming
 *   back from the note editor or a profile shows current data.
 * - A multi-photo spot shows a swipeable PhotoCarousel; photos come from
 *   the spot_photos table (get_spot is untracked, so it isn't changed).
 *   Older spots fall back to their single photo_url.
 * - The full-screen viewer opens on the tapped photo. For the cover it
 *   prefers styled_photo_url (a Photo Styles version, if one exists).
 *
 * Gotchas:
 * - A reply to a reply is stored with the TOP-LEVEL comment as its parent
 *   (see the reply button on replies), so threads never nest deeper than two.
 * - Only the comment's author can edit it; the author OR the spot's owner
 *   can delete it (enforced in the UI here; RLS is the real boundary).
 */
import { useState, useCallback, useEffect, useRef } from 'react';
import { View, Text, Image, Pressable, ScrollView, TextInput, StyleSheet, Alert, Share, KeyboardAvoidingView, Platform } from 'react-native';
import { useLocalSearchParams, useRouter, useFocusEffect, Stack } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { supabase } from '@/lib/supabase';
import { theme } from '@/constants/theme';
import { useAuth } from '@/context/AuthProvider';
import { ImageViewer } from '@/components/ImageViewer';
import { PhotoCarousel } from '@/components/PhotoCarousel';
import { fetchSpotPhotos, photosFor, fetchSpotStoragePaths, removeSpotFiles, type SpotPhoto } from '@/lib/spotPhotos';
import { ScreenBackground } from '@/components/ScreenBackground';
import { ActionSheet } from '@/components/ActionSheet';
import { ReportSheet, type ReportTarget } from '@/components/ReportSheet';
import { formatTimeAgo } from '@/lib/formatTimeAgo';
import { formatDMS, formatPlaceLine, formatDecimalCoords } from '@/lib/geocoding';
import { SpotDetailSkeleton } from '@/components/skeletons/SpotDetailSkeleton';
import { exposureLine, gearLine } from '@/lib/photoSettings';
import { useToast } from '@/context/ToastProvider';
import { friendlyError } from '@/lib/friendlyError';
import { haptics } from '@/lib/haptics';
import { IconButton } from '@/components/IconButton';
import { LightCard } from '@/components/LightCard';
import { CreatorCard } from '@/components/CreatorCard';

/** The spot plus creator profile fields, as returned by the get_spot RPC. */
type SpotDetail = {
  id: string; title: string; description: string | null; genre: string | null;
  best_time: string | null; time_of_day: string | null; photo_url: string | null;
  created_by: string | null; lng: number; lat: number; created_at: string;
  creator_username: string | null; creator_name: string | null; creator_avatar: string | null;
};
/**
 * One comment (top-level or reply) from the get_spot_comments RPC, including
 * the author's profile fields and like info for the current user.
 */
type CommentRow = {
  id: string; content: string; user_id: string; parent_comment_id: string | null; created_at: string;
  username: string | null; full_name: string | null; avatar_url: string | null;
  like_count: number; liked_by_me: boolean;
};

/** Display name for a comment author: username, then full name, then "traveler". */
function nameOf(c: { username: string | null; full_name: string | null }) {
  return c.username || c.full_name || 'traveler';
}
/**
 * Turns the flat comment list into top-level comments, each with a `replies`
 * array of the comments whose parent_comment_id points at it.
 */
function groupComments(rows: CommentRow[]) {
  const top = rows.filter((r) => !r.parent_comment_id);
  return top.map((t) => ({ ...t, replies: rows.filter((r) => r.parent_comment_id === t.id) }));
}

/**
 * Spot detail screen component. Loads the spot, social state and comments on
 * focus and renders a skeleton until the spot has arrived.
 */
export default function SpotDetail() {
  const toast = useToast();
  // The comment composer, focused by the comment icon in the action row.
  const commentInputRef = useRef<TextInput>(null);
  // Share sheet: send inside Wanderlens, or share outside the app.
  const [shareSheetVisible, setShareSheetVisible] = useState(false);
  // `id` is the spot id from the URL.
  // `cover`: optional URL of the photo that was tapped to get here, shown
  // in the loading state so the photo carries over (see SpotDetailSkeleton).
  const { id, cover } = useLocalSearchParams<{ id: string; cover?: string }>();
  const router = useRouter();
  const { session } = useAuth();
  const insets = useSafeAreaInsets();
  // The spot itself, its comments, and the viewer's like/save state.
  const [spot, setSpot] = useState<SpotDetail | null>(null);
  const [comments, setComments] = useState<CommentRow[]>([]);
  const [likeCount, setLikeCount] = useState(0);
  const [liked, setLiked] = useState(false);
  const [saved, setSaved] = useState(false);
  // Comment composer: current text and, if replying, which comment and handle.
  const [commentText, setCommentText] = useState('');
  const [replyingTo, setReplyingTo] = useState<{ id: string; handle: string } | null>(null);
  // Loading flag and full-screen photo viewer.
  const [loading, setLoading] = useState(true);
  // True when the spot itself could not be loaded (network failure, or the
  // spot was deleted). Shows a message with Retry instead of the skeleton.
  const [loadError, setLoadError] = useState(false);
  const [viewerVisible, setViewerVisible] = useState(false);
  // Which carousel photo the full-screen viewer shows.
  const [viewerIndex, setViewerIndex] = useState(0);
  // The spot's photos in order (cover first); empty until loaded.
  const [photos, setPhotos] = useState<SpotPhoto[]>([]);
  const [styledPhotoUrl, setStyledPhotoUrl] = useState<string | null>(null);
  // Live-capture metadata (set when the photo was taken in-app with location/weather). All null for ordinary uploads.
  const [geoTag, setGeoTag] = useState<{
    capture_lat: number | null; capture_lng: number | null; capture_altitude: number | null;
    captured_at: string | null; weather_temp_c: number | null; weather_condition: string | null;
    capture_place_name: string | null; capture_address: string | null;
  } | null>(null);
  // Where the spot is: the poster's own place name and the address parts
  // (20260944000000_spot_place_details.sql). Older spots only have location_label.
  // Set once the owner has edited the spot (20260947000000_edit_spot.sql).
  const [editedAt, setEditedAt] = useState<string | null>(null);
  // The carousel photo on screen, for its camera-settings line, and the
  // spot's "Gear & tips" note.
  const [photoIndex, setPhotoIndex] = useState(0);
  const [gearTips, setGearTips] = useState<string | null>(null);
  const [place, setPlace] = useState<{
    place_name: string | null; place_locality: string | null; place_state: string | null;
    place_country: string | null; place_postcode: string | null; location_label: string | null;
  } | null>(null);
  // The viewer's own notes attached to this spot.
  const [myNotes, setMyNotes] = useState<{ id: string; title: string }[]>([]);
  // Comment being acted on via long-press sheet, and the comment currently being edited inline.
  const [commentActionTarget, setCommentActionTarget] = useState<CommentRow | null>(null);
  const [reportTarget, setReportTarget] = useState<ReportTarget | null>(null);
  const [editingComment, setEditingComment] = useState<{ id: string; text: string } | null>(null);

  /**
   * Fetches everything the screen shows. Called on focus and after comment
   * changes. The spot itself is fetched first; if that fails the screen
   * switches to its error state. The remaining requests (likes, per-user
   * state, comments) are independent of each other and run in parallel.
   */
  const load = useCallback(async () => {
    if (!id) return;
    // get_spot is a legacy, untracked RPC — rather than risk changing its
    // return columns blind, styled_photo_url and the geo-tag capture
    // columns are fetched with a plain (RLS-covered, spots are public-read)
    // table select instead.
    const [{ data: spotData, error: spotError }, { data: extraRow, error: extraError }, photoMap] = await Promise.all([
      supabase.rpc('get_spot', { spot_id: id }).single(),
      supabase.from('spots')
        .select('styled_photo_url, capture_lat, capture_lng, capture_altitude, captured_at, weather_temp_c, weather_condition, capture_place_name, capture_address, place_name, place_locality, place_state, place_country, place_postcode, location_label, edited_at, gear_tips')
        .eq('id', id).maybeSingle(),
      fetchSpotPhotos([id]),
    ]);
    // .single() returns an error when no row matches, so a deleted spot and
    // a network failure both land here. Without this check the skeleton
    // would stay on screen forever.
    if (spotError || !spotData) {
      setLoadError(true);
      setLoading(false);
      return;
    }
    // The extra columns failing (e.g. a migration not yet run) shouldn't
    // blank the screen, but it shouldn't pass silently either.
    if (extraError) console.warn('spot detail extra columns failed', extraError.message);
    setLoadError(false);
    setSpot(spotData as SpotDetail);
    setPhotos(photosFor(photoMap, spotData as SpotDetail));
    setStyledPhotoUrl(extraRow?.styled_photo_url ?? null);
    setGeoTag(extraRow ?? null);
    setPlace(extraRow ?? null);
    setEditedAt(extraRow?.edited_at ?? null);
    setGearTips(extraRow?.gear_tips ?? null);

    // Everything below is independent, so fire it all at once (house
    // pattern, see .claude/rules/react-native.md) instead of one by one.
    const tasks: PromiseLike<unknown>[] = [
      // Total like count: a head-only count query, so no rows are downloaded.
      supabase.from('spot_likes').select('*', { count: 'exact', head: true }).eq('spot_id', id)
        .then(({ count }) => setLikeCount(count ?? 0)),
      // Comments with author info and like counts, flat; nested later by groupComments().
      supabase.rpc('get_spot_comments', { spot_id_param: id })
        .then(({ data: commentData }) => setComments((commentData as CommentRow[]) ?? [])),
    ];
    // Per-user state (liked, saved, my notes) only makes sense when signed in.
    if (session) {
      tasks.push(
        supabase.from('spot_likes').select('spot_id').eq('spot_id', id).eq('user_id', session.user.id).maybeSingle()
          .then(({ data: likeRow }) => setLiked(!!likeRow)),
        supabase.from('saved_spots').select('spot_id').eq('spot_id', id).eq('user_id', session.user.id).maybeSingle()
          .then(({ data: savedRow }) => setSaved(!!savedRow)),
        supabase.from('notes').select('id, title').eq('spot_id', id).eq('user_id', session.user.id).order('created_at', { ascending: false })
          .then(({ data: noteRows }) => setMyNotes(noteRows ?? [])),
      );
    }
    await Promise.all(tasks);
    setLoading(false);
  }, [id, session]);

  // Re-load whenever this screen gains focus (expo-router's focus-aware effect).
  useFocusEffect(useCallback(() => { load(); }, [load]));

  /**
   * Likes or unlikes the spot by inserting/deleting the viewer's spot_likes row,
   * then updates the heart and count locally without refetching. The UI
   * only changes once the write has succeeded.
   */
  async function toggleLike() {
    if (!session || !spot) return;
    haptics.toggle();
    if (liked) {
      const { error } = await supabase.from('spot_likes').delete().eq('spot_id', spot.id).eq('user_id', session.user.id);
      if (!error) { setLiked(false); setLikeCount((c) => c - 1); }
      else toast.error(friendlyError(error, "Couldn't remove your like. Try again."));
    } else {
      const { error } = await supabase.from('spot_likes').insert({ spot_id: spot.id, user_id: session.user.id });
      if (!error) { setLiked(true); setLikeCount((c) => c + 1); }
      else toast.error(friendlyError(error, "Couldn't save your like. Try again."));
    }
  }

  /** Saves or unsaves the spot for the viewer via the saved_spots table; the icon changes only on success. */
  async function toggleSave() {
    if (!session || !spot) return;
    haptics.toggle();
    if (saved) {
      const { error } = await supabase.from('saved_spots').delete().eq('spot_id', spot.id).eq('user_id', session.user.id);
      if (!error) setSaved(false);
      else toast.error(friendlyError(error, "Couldn't update your saved spots. Try again."));
    } else {
      const { error } = await supabase.from('saved_spots').insert({ spot_id: spot.id, user_id: session.user.id });
      if (!error) { setSaved(true); toast.show("Saved. You'll find it in Profile, under Saved."); }
      else toast.error(friendlyError(error, "Couldn't update your saved spots. Try again."));
    }
  }

  /**
   * Likes/unlikes a comment. Optimistic: the heart and count update first,
   * then the comment_likes row is inserted or deleted.
   */
  async function toggleCommentLike(comment: CommentRow) {
    if (!session) return;
    const isLiked = comment.liked_by_me;
    setComments((prev) => prev.map((c) => c.id === comment.id ? { ...c, liked_by_me: !isLiked, like_count: c.like_count + (isLiked ? -1 : 1) } : c));
    if (isLiked) await supabase.from('comment_likes').delete().eq('comment_id', comment.id).eq('user_id', session.user.id);
    else await supabase.from('comment_likes').insert({ comment_id: comment.id, user_id: session.user.id });
  }

  /**
   * Posts the composer text as a new comment, or as a reply when replyingTo is
   * set. On success clears the composer and reloads comments.
   */
  async function submitComment() {
    if (!session || !spot || !commentText.trim()) return;
    const { error } = await supabase.from('spot_comments').insert({
      spot_id: spot.id, user_id: session.user.id, content: commentText.trim(), parent_comment_id: replyingTo?.id ?? null,
    });
    if (error) { toast.error(friendlyError(error, "Couldn't post your comment. Try again.")); return; }
    setCommentText('');
    setReplyingTo(null);
    load();
  }

  /**
   * Opens the long-press action sheet for a comment, but only if the viewer
   * wrote it or owns the spot; otherwise the long-press does nothing.
   */
  function openCommentActions(comment: CommentRow) {
    if (session) setCommentActionTarget(comment);
  }

  /** Switches a comment into inline edit mode, seeded with its current text. */
  function startEditComment(comment: CommentRow) {
    setEditingComment({ id: comment.id, text: comment.content });
  }

  /** Saves an inline comment edit to spot_comments and reloads on success. */
  async function saveEditComment() {
    if (!editingComment || !editingComment.text.trim()) return;
    const { error } = await supabase.from('spot_comments').update({ content: editingComment.text.trim() }).eq('id', editingComment.id);
    setEditingComment(null);
    if (!error) load();
    else Alert.alert('Could not save', 'Please try again.');
  }

  /** Confirms, then deletes a comment together with its replies, and reloads. */
  function deleteComment(comment: CommentRow) {
    Alert.alert('Delete this comment?', 'This cannot be undone.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          // Replies aren't guaranteed to cascade-delete with their parent —
          // remove them explicitly first regardless of the live FK config.
          await supabase.from('spot_comments').delete().eq('parent_comment_id', comment.id);
          const { error } = await supabase.from('spot_comments').delete().eq('id', comment.id);
          if (error) Alert.alert('Could not delete', 'Please try again.');
          load();
        },
      },
    ]);
  }

  /** Opens the OS share sheet with the spot title and, if present, its photo URL. */
  function handleShare() {
    if (!spot) return;
    Share.share({ message: `Check out "${spot.title}" on Wanderlens${spot.photo_url ? '\n' + spot.photo_url : ''}` });
  }
  /** Jumps to the Map tab, passing the spot's coordinates so the map can centre on it. */
  function viewOnMap() {
    if (!spot) return;
    router.push({ pathname: '/(tabs)/map', params: { focusLat: String(spot.lat), focusLng: String(spot.lng) } });
  }
  /** Opens another user's public profile (creator or commenter). */
  function goToProfile(userId: string | null) {
    if (userId) router.push({ pathname: '/user/[id]', params: { id: userId } });
  }
  /** Confirms, then deletes the spot (owner only; button shown only to the creator) and goes back. */
  function handleDelete() {
    if (!spot) return;
    Alert.alert('Delete this spot?', 'This cannot be undone.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: async () => {
        // The file paths are read first: the spot_photos rows cascade away
        // with the spot. Only leave the screen once the delete has gone
        // through; file clean-up is best-effort after that.
        const paths = await fetchSpotStoragePaths(spot.id);
        const { error } = await supabase.from('spots').delete().eq('id', spot.id);
        if (error) Alert.alert('Could not delete spot', 'Check your connection and try again.');
        else { removeSpotFiles(paths); router.back(); }
      } },
    ]);
  }

  // Settings of the photo the carousel is showing (none for older spots).
  const photoSetKey = photos.map((p) => p.photo_url).join('|');
  // A different photo set means the carousel remounted on photo 1.
  useEffect(() => { setPhotoIndex(0); }, [photoSetKey]);
  const currentSettings = photos[photoIndex]?.settings ?? null;
  const currentExposure = currentSettings ? exposureLine(currentSettings) : '';
  const currentGear = currentSettings ? gearLine(currentSettings) : '';
  // If any photo has settings, every photo gets the line (a muted "none"
  // when it has none), so swiping doesn't make the page jump.
  const anyPhotoHasSettings = photos.some((p) => !!p.settings && (exposureLine(p.settings) || gearLine(p.settings)));

  // "Tawang · Arunachal Pradesh · India · PIN 790104" (only spots with a place_name store the parts).
  const placeLine = place?.place_name
    ? formatPlaceLine({ locality: place.place_locality, state: place.place_state, country: place.place_country, postcode: place.place_postcode })
    : '';

  // Error state: the spot could not be loaded. Offers Retry and a way back.
  if (loadError) {
    return (
      <ScreenBackground>
        <Stack.Screen options={{ headerShown: false }} />
        <View style={styles.center}>
          <Text style={styles.errorText}>Couldn&apos;t load this spot. It may have been deleted, or you might be offline.</Text>
          <Pressable onPress={() => { setLoading(true); load(); }} style={styles.retryBtn} accessibilityRole="button">
            <Text style={styles.retryText}>Retry</Text>
          </Pressable>
          <Pressable onPress={() => router.back()} style={styles.errorBackBtn} accessibilityRole="button">
            <Text style={styles.errorBackText}>Go back</Text>
          </Pressable>
        </View>
      </ScreenBackground>
    );
  }

  // Loading state: the skeleton placeholder until the spot has loaded.
  if (loading || !spot) {
    return (
      <ScreenBackground>
        <Stack.Screen options={{ headerShown: false }} />
        <SpotDetailSkeleton coverUri={cover} />
      </ScreenBackground>
    );
  }

  // Derived values for rendering: creator display name and the nested comment tree.
  const creatorHandle = spot.creator_username || spot.creator_name || 'traveler';
  const grouped = groupComments(comments);

  // Loaded state. KeyboardAvoidingView lifts the comment input above the
  // on-screen keyboard (padding on iOS, height on Android).
  return (
    <ScreenBackground>
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
      <Stack.Screen options={{ headerShown: false }} />

      {/* Scrollable content; keyboardShouldPersistTaps lets taps on buttons register while the keyboard is open. */}
      <ScrollView style={{ flex: 1 }} contentContainerStyle={{ paddingBottom: 24 }} keyboardShouldPersistTaps="handled">
        {/* Hero photo (tap for full screen) with a floating back button. */}
        <View>
          <PhotoCarousel
            // Remounts (back to photo 1) only when the photo set itself
            // changes, e.g. after an edit; a refocus keeps your place.
            key={photoSetKey}
            photos={photos}
            height={300}
            label={spot.title}
            onPress={(i) => { setViewerIndex(i); setViewerVisible(true); }}
            onIndexChange={setPhotoIndex}
            // Double-tap only ever likes (never unlikes), like every photo app.
            onDoubleTap={() => { if (!liked) toggleLike(); else haptics.toggle(); }}
          />
          <IconButton icon="chevron-back" variant="scrim" iconSize={20} onPress={() => router.back()} accessibilityLabel="Back" style={[styles.backBtn, { top: insets.top + 10 }]} />
        </View>

        <View style={styles.body}>
          {/* Creator row: avatar or initial, tap to open their profile. */}
          <Pressable style={styles.creatorRow} onPress={() => goToProfile(spot.created_by)}>
            <View style={styles.creatorAvatar}>
              {spot.creator_avatar ? <Image source={{ uri: spot.creator_avatar }} style={styles.creatorAvatarImage} /> : <Text style={styles.creatorAvatarText}>{creatorHandle.charAt(0).toUpperCase()}</Text>}
            </View>
            <Text style={styles.creatorName}>{creatorHandle}</Text>
          </Pressable>

          {/* Title, tag chips (genre, time of day, best time), description and age. */}
          <Text style={styles.title}>{spot.title}</Text>
          {/* Location: the poster's own place name (older spots: their saved label), the address line, and exact coordinates that open the map. */}
          <View style={styles.placeBlock}>
            {(place?.place_name || place?.location_label) ? (
              <View style={styles.placeNameRow}>
                <Ionicons name="location" size={14} color={theme.color.gold} />
                <Text style={styles.placeName}>{place.place_name || place.location_label}</Text>
              </View>
            ) : null}
            {placeLine ? <Text style={styles.placeMeta}>{placeLine}</Text> : null}
            {/* Coordinates always exist; tapping them opens the map there. */}
            <Pressable onPress={viewOnMap} style={styles.placeCoordsBtn} accessibilityRole="button" accessibilityLabel="Coordinates. View on map">
              <Ionicons name="map-outline" size={13} color={theme.color.gold} />
              <Text style={styles.placeCoords}>{formatDecimalCoords(spot.lat, spot.lng)}</Text>
            </Pressable>
          </View>
          <View style={styles.metaRow}>
            {spot.genre && <View style={styles.tag}><Text style={styles.tagText}>{spot.genre}</Text></View>}
            {spot.time_of_day && <View style={styles.tag}><Text style={styles.tagText}>{spot.time_of_day}</Text></View>}
            {spot.best_time && <View style={styles.tag}><Text style={styles.tagText}>{spot.best_time}</Text></View>}
          </View>
          {/* When the light is good here: next golden/blue hour at the spot's own coordinates. */}
          <LightCard lat={spot.lat} lng={spot.lng} />
          {/* How the photo on screen was shot (follows the carousel). */}
          {anyPhotoHasSettings ? (
            <View
              style={styles.settingsBlock}
              accessible
              accessibilityLabel={currentExposure || currentGear
                ? `Photo ${photoIndex + 1} camera settings: ${[currentExposure, currentGear].filter(Boolean).join(', ')}`
                : `No camera settings for photo ${photoIndex + 1}`}>
              <Ionicons name="aperture-outline" size={14} color={theme.color.gold} />
              <View style={styles.settingsText}>
                {photos.length > 1 ? <Text style={styles.settingsPrefix}>PHOTO {photoIndex + 1}/{photos.length}</Text> : null}
                {currentExposure || currentGear ? (
                  <>
                    {currentExposure ? <Text style={styles.settingsLine}>{currentExposure}</Text> : null}
                    {currentGear ? <Text style={styles.settingsGear}>{currentGear}</Text> : null}
                  </>
                ) : (
                  <Text style={styles.settingsGear}>No camera settings for this photo</Text>
                )}
              </View>
            </View>
          ) : null}
          {spot.description && <Text style={styles.description}>{spot.description}</Text>}
          {gearTips ? (
            <View style={styles.gearBlock}>
              <Text style={styles.gearLabel} accessibilityRole="header">Gear & tips</Text>
              <Text style={styles.gearText}>{gearTips}</Text>
            </View>
          ) : null}
          {/* "· edited": people may have liked or commented on an earlier version. */}
          <Text style={styles.timeAgo}>{formatTimeAgo(spot.created_at)}{editedAt ? ' · edited' : ''}</Text>
          {/* Live-capture geo tag: place, coordinates in degrees/minutes/seconds, altitude and weather, shown only when capture coordinates exist. */}
          {geoTag?.capture_lat != null && geoTag?.capture_lng != null && (
            <>
              <Text style={styles.geoTagText}>
                📍 Captured live · {geoTag.capture_place_name ? `${geoTag.capture_place_name} · ` : ''}{formatDMS(geoTag.capture_lat, 'lat')} {formatDMS(geoTag.capture_lng, 'lng')}
                {geoTag.capture_altitude != null ? ` · ${Math.round(geoTag.capture_altitude)}m` : ''}
                {geoTag.weather_temp_c != null ? ` · ${Math.round(geoTag.weather_temp_c)}°C${geoTag.weather_condition ? `, ${geoTag.weather_condition}` : ''}` : ''}
              </Text>
              {geoTag.capture_address && <Text style={styles.geoTagAddress}>{geoTag.capture_address}</Text>}
            </>
          )}

          {/* Action bar: like, comment count, share, send in a chat, save, and view on map. */}
          <View style={styles.actionRow}>
            {/* Heart toggles the like; the count next to it opens "Liked by". */}
            <View style={styles.likePair}>
              <Pressable onPress={toggleLike} style={styles.likeTarget} hitSlop={{ top: 11, bottom: 11, left: 11, right: 2 }} accessibilityRole="button" accessibilityState={{ selected: liked }} accessibilityLabel={liked ? 'Unlike' : 'Like'}>
                <Ionicons name={liked ? 'heart' : 'heart-outline'} size={22} color={liked ? theme.color.ember : theme.color.cream} />
              </Pressable>
              <Pressable
                onPress={() => router.push({ pathname: '/spot-likes/[id]', params: { id: spot.id } })}
                disabled={likeCount === 0}
                style={styles.likeTarget}
                hitSlop={{ top: 14, bottom: 14, left: 2, right: 16 }}
                accessibilityRole="button"
                accessibilityState={{ disabled: likeCount === 0 }}
                accessibilityLabel={`${likeCount} ${likeCount === 1 ? 'like' : 'likes'}. See who liked this`}>
                <Text style={styles.actionText}>{likeCount}</Text>
              </Pressable>
            </View>
            <Pressable
              onPress={() => commentInputRef.current?.focus()}
              style={styles.actionBtn}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel={`${comments.length} ${comments.length === 1 ? 'comment' : 'comments'}. Write a comment`}
            >
              <Ionicons name="chatbubble-outline" size={20} color={theme.color.cream} />
              <Text style={styles.actionText}>{comments.length}</Text>
            </Pressable>
            <Pressable accessibilityRole="button" accessibilityLabel="Share this spot" accessibilityHint="Send it to someone on Wanderlens or share it outside the app" onPress={() => setShareSheetVisible(true)} style={styles.actionBtn} hitSlop={8}>
              <Ionicons name="share-outline" size={20} color={theme.color.cream} />
            </Pressable>
            <Pressable accessibilityRole="button" accessibilityState={{ selected: saved }} accessibilityLabel={saved ? 'Unsave this spot' : 'Save this spot'} onPress={toggleSave} style={[styles.actionBtn, styles.saveAction]} hitSlop={8}>
              <Ionicons name={saved ? 'bookmark' : 'bookmark-outline'} size={20} color={saved ? theme.color.gold : theme.color.cream} />
            </Pressable>
          </View>

          {/* Edit and Delete for the spot's creator, Report for everyone else. */}
          {session && spot.created_by !== session.user.id && (
            <Pressable onPress={() => setReportTarget({ type: 'spot', id: spot.id })} style={[styles.ownerBtn, styles.reportBtn]} accessibilityRole="button" accessibilityLabel="Report this spot">
              <Ionicons name="flag-outline" size={14} color={theme.color.muted} />
              <Text style={styles.reportBtnText}>Report spot</Text>
            </Pressable>
          )}
          {spot.created_by === session?.user.id && (
            <View style={styles.ownerRow}>
              {/* Edit reuses Add Spot in edit mode; it refreshes this screen on the way back (useFocusEffect). */}
              <Pressable onPress={() => router.push({ pathname: '/add-spot', params: { editId: spot.id } })} style={styles.ownerBtn} accessibilityRole="button" accessibilityLabel="Edit spot">
                <Ionicons name="create-outline" size={15} color={theme.color.gold} />
                <Text style={styles.editBtnText}>Edit spot</Text>
              </Pressable>
              <Pressable onPress={handleDelete} style={styles.ownerBtn} accessibilityRole="button" accessibilityLabel="Delete spot">
                <Ionicons name="trash-outline" size={15} color={theme.color.ember} />
                <Text style={styles.deleteBtnText}>Delete spot</Text>
              </Pressable>
            </View>
          )}

          {/* The viewer's private notes for this spot, with an "Add note" shortcut into the note editor. */}
          {/* The person behind the spot: why you match, and Connect / Message. */}
          {spot.created_by && (
            <CreatorCard userId={spot.created_by} name={creatorHandle} avatarUrl={spot.creator_avatar} />
          )}

          {session && (
            <View style={styles.notesSection}>
              <View style={styles.notesSectionHeader}>
                <Text style={styles.notesSectionHeading}>Your notes</Text>
                <Pressable onPress={() => router.push({ pathname: '/note-editor', params: { spotId: spot.id } })} style={styles.notesAddBtn} accessibilityLabel="Add a note for this spot">
                  <Ionicons name="add" size={16} color={theme.color.gold} />
                  <Text style={styles.notesAddBtnText}>Add note</Text>
                </Pressable>
              </View>
              {myNotes.map((n) => (
                <Pressable key={n.id} onPress={() => router.push({ pathname: '/note-editor', params: { id: n.id } })} style={styles.noteRow}>
                  <Ionicons name="document-text-outline" size={14} color={theme.color.muted} />
                  <Text style={styles.noteRowText} numberOfLines={1}>{n.title}</Text>
                </Pressable>
              ))}
            </View>
          )}

          {/* Comments section: top-level comments, each followed by its indented replies. */}
          <View style={styles.divider} />
          <Text style={styles.commentsHeading}>Comments</Text>

          {grouped.map((c) => (
            <View key={c.id} style={{ marginBottom: 16 }}>
              {/* Long-press a comment (or its "...") for edit/delete/report; tap avatar or name for the profile. */}
              <Pressable style={styles.commentRow} onLongPress={() => openCommentActions(c)} delayLongPress={250}>
                <Pressable onPress={() => goToProfile(c.user_id)}>
                  <View style={styles.commentAvatar}>
                    {c.avatar_url ? <Image source={{ uri: c.avatar_url }} style={styles.commentAvatarImage} /> : <Text style={styles.commentAvatarText}>{nameOf(c).charAt(0).toUpperCase()}</Text>}
                  </View>
                </Pressable>
                <View style={{ flex: 1 }}>
                  <Pressable onPress={() => goToProfile(c.user_id)}><Text style={styles.commentName}>{nameOf(c)}</Text></Pressable>
                  {/* Inline editor when this comment is being edited, otherwise text, time and Reply. */}
                  {editingComment?.id === c.id ? (
                    <View>
                      <TextInput
                        style={styles.commentEditInput}
                        value={editingComment.text}
                        onChangeText={(text) => setEditingComment({ id: c.id, text })}
                        maxLength={1000}
                        multiline
                        autoFocus
                      />
                      <View style={styles.commentActionsRow}>
                        <Pressable onPress={() => setEditingComment(null)}><Text style={styles.commentActionText}>Cancel</Text></Pressable>
                        <Pressable onPress={saveEditComment}><Text style={[styles.commentActionText, { color: theme.color.gold }]}>Save</Text></Pressable>
                      </View>
                    </View>
                  ) : (
                    <>
                      <Text style={styles.commentText}>{c.content}</Text>
                      <View style={styles.commentActionsRow}>
                        <Text style={styles.commentTimeAgo}>{formatTimeAgo(c.created_at)}</Text>
                        <Pressable onPress={() => setReplyingTo({ id: c.id, handle: nameOf(c) })}>
                          <Text style={styles.commentActionText}>Reply</Text>
                        </Pressable>
                        <Pressable onPress={() => openCommentActions(c)} hitSlop={12} accessibilityRole="button" accessibilityLabel={`More options for ${nameOf(c)}'s comment`}>
                          <Ionicons name="ellipsis-horizontal" size={14} color={theme.color.muted} />
                        </Pressable>
                      </View>
                    </>
                  )}
                </View>
                <Pressable onPress={() => toggleCommentLike(c)} style={styles.commentLikeCol}>
                  <Ionicons name={c.liked_by_me ? 'heart' : 'heart-outline'} size={14} color={c.liked_by_me ? theme.color.ember : theme.color.muted} />
                  {c.like_count > 0 && <Text style={styles.commentLikeCount}>{c.like_count}</Text>}
                </Pressable>
              </Pressable>

              {/* Replies: indented and smaller. Replying to a reply still targets the top-level comment c. */}
              {c.replies.map((r) => (
                <Pressable key={r.id} style={[styles.commentRow, { marginLeft: 40, marginTop: 10 }]} onLongPress={() => openCommentActions(r)} delayLongPress={250}>
                  <Pressable onPress={() => goToProfile(r.user_id)}>
                    <View style={styles.replyAvatar}>
                      {r.avatar_url ? <Image source={{ uri: r.avatar_url }} style={styles.commentAvatarImage} /> : <Text style={styles.replyAvatarText}>{nameOf(r).charAt(0).toUpperCase()}</Text>}
                    </View>
                  </Pressable>
                  <View style={{ flex: 1 }}>
                    <Pressable onPress={() => goToProfile(r.user_id)}><Text style={styles.commentName}>{nameOf(r)}</Text></Pressable>
                    {editingComment?.id === r.id ? (
                      <View>
                        <TextInput
                          style={styles.commentEditInput}
                          value={editingComment.text}
                          onChangeText={(text) => setEditingComment({ id: r.id, text })}
                          maxLength={1000}
                          multiline
                          autoFocus
                        />
                        <View style={styles.commentActionsRow}>
                          <Pressable onPress={() => setEditingComment(null)}><Text style={styles.commentActionText}>Cancel</Text></Pressable>
                          <Pressable onPress={saveEditComment}><Text style={[styles.commentActionText, { color: theme.color.gold }]}>Save</Text></Pressable>
                        </View>
                      </View>
                    ) : (
                      <>
                        <Text style={styles.commentText}>{r.content}</Text>
                        <View style={styles.commentActionsRow}>
                          <Text style={styles.commentTimeAgo}>{formatTimeAgo(r.created_at)}</Text>
                          <Pressable onPress={() => setReplyingTo({ id: c.id, handle: nameOf(r) })}>
                            <Text style={styles.commentActionText}>Reply</Text>
                          </Pressable>
                          <Pressable onPress={() => openCommentActions(r)} hitSlop={12} accessibilityRole="button" accessibilityLabel={`More options for ${nameOf(r)}'s comment`}>
                            <Ionicons name="ellipsis-horizontal" size={14} color={theme.color.muted} />
                          </Pressable>
                        </View>
                      </>
                    )}
                  </View>
                  <Pressable onPress={() => toggleCommentLike(r)} style={styles.commentLikeCol}>
                    <Ionicons name={r.liked_by_me ? 'heart' : 'heart-outline'} size={13} color={r.liked_by_me ? theme.color.ember : theme.color.muted} />
                    {r.like_count > 0 && <Text style={styles.commentLikeCount}>{r.like_count}</Text>}
                  </Pressable>
                </Pressable>
              ))}
            </View>
          ))}
          {/* Empty state for comments. */}
          {comments.length === 0 && <Text style={styles.noComments}>Be the first to comment.</Text>}
        </View>
      </ScrollView>

      {/* "Replying to @handle" bar above the composer, with a cancel button. */}
      {replyingTo && (
        <View style={styles.replyingBar}>
          <Text style={styles.replyingText}>Replying to @{replyingTo.handle}</Text>
          <Pressable onPress={() => setReplyingTo(null)}><Text style={styles.replyingCancel}>✕</Text></Pressable>
        </View>
      )}
      {/* Comment composer pinned at the bottom, padded for the device's safe-area inset. */}
      <View style={[styles.commentInputRow, { paddingBottom: Math.max(insets.bottom, 14) }]}>
        <TextInput ref={commentInputRef} style={styles.commentInput} placeholder={replyingTo ? `Reply to ${replyingTo.handle}...` : 'Add a comment...'} placeholderTextColor={theme.color.muted} value={commentText} onChangeText={setCommentText} maxLength={1000} />
        <Pressable hitSlop={3} accessibilityRole="button" accessibilityLabel="Post comment" onPress={submitComment} style={styles.sendBtn}><Ionicons name="send" size={17} color={theme.color.dusk} /></Pressable>
      </View>

      {/* Full-screen photo viewer, showing the styled version when one exists. */}
      <ImageViewer visible={viewerVisible} uri={viewerIndex === 0 ? (styledPhotoUrl ?? photos[0]?.photo_url) : photos[viewerIndex]?.photo_url} onClose={() => setViewerVisible(false)} />

      <ActionSheet
        visible={shareSheetVisible}
        onClose={() => setShareSheetVisible(false)}
        title="Share this spot"
        options={[
          { key: 'send', label: 'Send to someone on Wanderlens', icon: 'paper-plane-outline', onPress: () => router.push({ pathname: '/new-message', params: { shareSpotId: spot.id } }) },
          { key: 'out', label: 'Share outside the app', icon: 'share-social-outline', onPress: () => setTimeout(handleShare, 300) },
        ]}
      />
      {/* Comment actions. Your own: edit, delete. Someone else's: report, plus delete if it's your spot. */}
      <ActionSheet
        visible={!!commentActionTarget}
        onClose={() => setCommentActionTarget(null)}
        options={[
          ...(commentActionTarget?.user_id === session?.user.id
            ? [{ key: 'edit', label: 'Edit', icon: 'create-outline' as const, onPress: () => commentActionTarget && startEditComment(commentActionTarget) }]
            : [{ key: 'report', label: 'Report comment', icon: 'flag-outline' as const, destructive: true, onPress: () => commentActionTarget && setReportTarget({ type: 'comment', id: commentActionTarget.id }) }]),
          ...(session && [commentActionTarget?.user_id, spot.created_by].includes(session.user.id)
            ? [{ key: 'delete', label: 'Delete', icon: 'trash-outline' as const, destructive: true, onPress: () => commentActionTarget && deleteComment(commentActionTarget) }]
            : []),
        ]}
      />
      <ReportSheet target={reportTarget} onClose={() => setReportTarget(null)} />
    </KeyboardAvoidingView>
    </ScreenBackground>
  );
}

// Styles use design tokens (colors, fonts, radii) from constants/theme.ts.
const styles = StyleSheet.create({
  saveAction: { marginLeft: 'auto' },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  // Load-error state (matches the Retry pattern in app/(tabs)/chat.tsx)
  errorText: { fontFamily: theme.font.bodyRegular, fontSize: theme.type.small, color: theme.color.muted, textAlign: 'center', paddingHorizontal: 40 },
  retryBtn: { marginTop: 16, borderWidth: 1, borderColor: theme.color.surface2, borderRadius: theme.radius.md, paddingVertical: 12, paddingHorizontal: 24 },
  retryText: { fontFamily: theme.font.body, fontSize: theme.type.small, color: theme.color.gold },
  errorBackBtn: { marginTop: 8, paddingVertical: 12, paddingHorizontal: 24 },
  errorBackText: { fontFamily: theme.font.body, fontSize: theme.type.small, color: theme.color.muted },
  // Hero and creator
  backBtn: { position: 'absolute', left: 16 },
  body: { padding: 20 },
  creatorRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 14 },
  creatorAvatar: { width: 28, height: 28, borderRadius: theme.radius.pill, backgroundColor: theme.color.gold, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  creatorAvatarImage: { width: '100%', height: '100%' },
  creatorAvatarText: { fontFamily: theme.font.display, fontSize: theme.type.micro, color: theme.color.dusk },
  creatorName: { fontFamily: theme.font.body, fontSize: theme.type.small, color: theme.color.gold },
  // Title, tags, description, geo tag
  title: { fontFamily: theme.font.display, fontSize: theme.type.h2, color: theme.color.cream },
  placeBlock: { marginTop: 8 },
  placeNameRow: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  placeName: { flexShrink: 1, fontFamily: theme.font.body, fontSize: theme.type.body, color: theme.color.cream },
  placeMeta: { fontFamily: theme.font.mono, fontSize: theme.type.caption, color: theme.color.muted, marginTop: 4 },
  placeCoordsBtn: { alignSelf: 'flex-start', minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 4 },
  placeCoords: { fontFamily: theme.font.mono, fontSize: theme.type.caption, color: theme.color.gold },
  metaRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 12 },
  tag: { backgroundColor: theme.color.surface, borderWidth: 1, borderColor: theme.color.surface2, borderRadius: theme.radius.pill, paddingVertical: 5, paddingHorizontal: 12 },
  tagText: { fontFamily: theme.font.mono, fontSize: theme.type.micro, color: theme.color.gold },
  description: { fontFamily: theme.font.bodyRegular, fontSize: theme.type.body, color: theme.color.cream, marginTop: 14, lineHeight: 20 },
  // Camera settings (data, so IBM Plex Mono) and the Gear & tips note.
  settingsBlock: { flexDirection: 'row', gap: 8, marginTop: 12, alignItems: 'flex-start' },
  settingsText: { flex: 1 },
  settingsPrefix: { fontFamily: theme.font.mono, fontSize: theme.type.micro, color: theme.color.muted, letterSpacing: 0.5, marginBottom: 2 },
  settingsLine: { fontFamily: theme.font.mono, fontSize: theme.type.caption, color: theme.color.cream },
  settingsGear: { fontFamily: theme.font.mono, fontSize: theme.type.caption, color: theme.color.muted, marginTop: 4 },
  gearBlock: { marginTop: 16, padding: 12, borderRadius: theme.radius.md, backgroundColor: theme.color.surface },
  gearLabel: { fontFamily: theme.font.body, fontSize: theme.type.caption, color: theme.color.gold, marginBottom: 4 },
  gearText: { fontFamily: theme.font.bodyRegular, fontSize: theme.type.small, color: theme.color.cream, lineHeight: 19 },
  timeAgo: { fontFamily: theme.font.mono, fontSize: theme.type.micro, color: theme.color.muted, marginTop: 8 },
  geoTagText: { fontFamily: theme.font.mono, fontSize: theme.type.micro, color: theme.color.gold, marginTop: 4 },
  geoTagAddress: { fontFamily: theme.font.bodyRegular, fontSize: theme.type.micro, color: theme.color.muted, marginTop: 2 },
  // Action bar and owner delete
  actionRow: { flexDirection: 'row', alignItems: 'center', gap: 18, marginTop: 20, paddingTop: 16, borderTopWidth: 1, borderTopColor: theme.color.surface2 },
  actionBtn: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  // Heart and like count sit 5px apart like the other actions; hitSlop (not
  // a wide box) makes each a ~44pt target: the heart likes, the number opens "Liked by".
  likePair: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  likeTarget: { alignItems: 'center', justifyContent: 'center' },
  actionText: { fontFamily: theme.font.body, fontSize: theme.type.small, color: theme.color.cream },
  ownerRow: { flexDirection: 'row', gap: 24, marginTop: 12 },
  ownerBtn: { flexDirection: 'row', alignItems: 'center', gap: 4, minHeight: 44 },
  reportBtn: { alignSelf: 'flex-start', marginTop: 4 },
  reportBtnText: { color: theme.color.muted, fontFamily: theme.font.bodyRegular, fontSize: theme.type.caption },
  editBtnText: { color: theme.color.gold, fontFamily: theme.font.body, fontSize: theme.type.small },
  deleteBtnText: { color: theme.color.ember, fontFamily: theme.font.body, fontSize: theme.type.small },
  // Notes section
  notesSection: { marginTop: 20 },
  notesSectionHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  notesSectionHeading: { fontFamily: theme.font.body, fontSize: theme.type.small, color: theme.color.muted },
  notesAddBtn: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  notesAddBtnText: { fontFamily: theme.font.body, fontSize: theme.type.caption, color: theme.color.gold },
  noteRow: { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: theme.color.surface, borderWidth: 1, borderColor: theme.color.surface2, borderRadius: theme.radius.sm, padding: 10, marginTop: 10 },
  noteRowText: { flex: 1, fontFamily: theme.font.bodyRegular, fontSize: theme.type.small, color: theme.color.cream },
  // Comments
  divider: { height: 1, backgroundColor: theme.color.surface2, marginTop: 24, marginBottom: 16 },
  commentsHeading: { fontFamily: theme.font.display, fontSize: theme.type.body, color: theme.color.cream, marginBottom: 14 },
  commentRow: { flexDirection: 'row', gap: 10, alignItems: 'flex-start' },
  commentAvatar: { width: 30, height: 30, borderRadius: theme.radius.pill, backgroundColor: theme.color.surface2, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  replyAvatar: { width: 24, height: 24, borderRadius: theme.radius.pill, backgroundColor: theme.color.surface2, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  commentAvatarImage: { width: '100%', height: '100%' },
  commentAvatarText: { fontFamily: theme.font.display, fontSize: theme.type.caption, color: theme.color.gold },
  replyAvatarText: { fontFamily: theme.font.display, fontSize: theme.type.micro, color: theme.color.gold },
  commentName: { fontFamily: theme.font.body, fontSize: theme.type.small, color: theme.color.cream },
  commentText: { fontFamily: theme.font.bodyRegular, fontSize: theme.type.small, color: theme.color.muted, marginTop: 2 },
  commentEditInput: { fontFamily: theme.font.bodyRegular, fontSize: theme.type.small, color: theme.color.cream, marginTop: 2, borderWidth: 1, borderColor: theme.color.surface2, borderRadius: theme.radius.sm, padding: 8 },
  commentActionsRow: { flexDirection: 'row', gap: 14, marginTop: 5 },
  commentTimeAgo: { fontFamily: theme.font.mono, fontSize: theme.type.micro, color: theme.color.muted },
  commentActionText: { fontFamily: theme.font.body, fontSize: theme.type.micro, color: theme.color.gold },
  commentLikeCol: { alignItems: 'center', gap: 2, paddingTop: 2 },
  commentLikeCount: { fontFamily: theme.font.mono, fontSize: theme.type.micro, color: theme.color.muted },
  noComments: { fontFamily: theme.font.bodyRegular, fontSize: theme.type.small, color: theme.color.muted },
  // Reply bar and comment composer
  replyingBar: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 20, paddingVertical: 8, backgroundColor: theme.color.surface, borderTopWidth: 1, borderTopColor: theme.color.surface2 },
  replyingText: { fontFamily: theme.font.bodyRegular, fontSize: theme.type.caption, color: theme.color.gold },
  replyingCancel: { color: theme.color.muted, fontSize: theme.type.small },
  commentInputRow: { flexDirection: 'row', gap: 10, paddingTop: 12, paddingHorizontal: 14, borderTopWidth: 1, borderTopColor: theme.color.surface2, backgroundColor: theme.color.dusk, alignItems: 'center' },
  commentInput: { flex: 1, backgroundColor: theme.color.surface, borderRadius: theme.radius.lg, paddingHorizontal: 16, paddingVertical: 10, color: theme.color.cream, fontFamily: theme.font.bodyRegular, fontSize: theme.type.small, borderWidth: 1, borderColor: theme.color.surface2 },
  sendBtn: { width: 38, height: 38, borderRadius: theme.radius.pill, backgroundColor: theme.color.gold, alignItems: 'center', justifyContent: 'center' },
});