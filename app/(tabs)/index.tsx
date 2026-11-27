/**
 * Route: / (the (tabs) index), the Feed tab and the app's home screen.
 *
 * Purpose: the first screen a signed-in, onboarded user sees (guard 2 in
 * app/_layout.tsx). A golden-hour hero greets the user, followed by
 * personalized horizontal strips ("Spots near you", "Photographers who've shot nearby")
 * and then a vertical, Instagram-style feed of community spots with like,
 * comment and save actions. A camera FAB opens the geo-tagged spot camera.
 *
 * How it works:
 * - Refreshing feels instant after the first visit: skeletons show only on
 *   the very first load, later focus refreshes run quietly behind the posts
 *   on screen, unchanged posts keep their object identity, and each post is
 *   a memoized FeedPostCard, so liking one re-renders only that card. The
 *   nearby strips (GPS + two RPCs) refresh at most every 2 minutes.
 * - On every focus it reloads, in parallel: the feed (`explore_spots` RPC), the
 *   user's liked and saved spot ids (`spot_likes`, `saved_spots` tables) and
 *   the device location. Once location is known it calls the `nearby_spots`
 *   and `nearby_photographers` RPCs (30 km radius). nearby_photographers
 *   returns people who have POSTED a spot within that radius, closest
 *   first; it doesn't know where users are right now (profiles have no
 *   coordinates), hence the strip's "who've shot nearby" wording.
 * - A Supabase RPC is a Postgres function called with supabase.rpc(); the
 *   project uses RPCs for reads so joined data (creator profile, like and
 *   comment counts) arrives in one round trip instead of N+1 queries.
 * - Likes and saves are optimistic: local state flips immediately, then the
 *   insert/delete is sent to the table.
 * - Genre / time-of-day filters live in FilterSheet; the order (For you,
 *   Recent, Nearby, Most liked, Most discussed) comes from SortChips. Both
 *   feed into `explore_spots` (supabase/migrations/20260940000000_explore_and_likers.sql),
 *   which replaced the untracked legacy `feed_spots` here.
 * - Tapping "N likes" opens /spot-likes/[id], the list of who liked it.
 * - The hero label ("GOLDEN HOUR · 42M") comes from useGoldenHour, which uses
 *   the current coordinates.
 * - The bell opens /notifications and shows an unread badge from
 *   NotificationsProvider.
 *
 * Why useFocusEffect: tab screens stay mounted when you switch tabs, so a
 * plain useEffect would only fetch once; useFocusEffect re-runs each time the
 * tab comes back into view, so likes/saves made elsewhere show up here.
 */
import { FeedPostCard, type FeedPost } from "@/components/FeedPostCard";
import { FilterSheet } from "@/components/FilterSheet";
import { PolaroidCard } from "@/components/PolaroidCard";
import { ScreenBackground } from "@/components/ScreenBackground";
import { FeedPostSkeleton } from "@/components/skeletons/FeedPostSkeleton";
import {
  SortChips,
  sortUsesWindow,
  type FeedSort,
  type FeedWindow,
} from "@/components/SortChips";
import { theme } from "@/constants/theme";
import { useAuth } from "@/context/AuthProvider";
import { useNotifications } from "@/context/NotificationsProvider";
import { useGoldenHour } from "@/hooks/useGoldenHour";
import { useToast } from "@/context/ToastProvider";
import { Avatar } from "@/components/Avatar";
import { Button } from "@/components/Button";
import { EmptyState } from "@/components/EmptyState";
import { IconButton } from "@/components/IconButton";
import { friendlyError } from "@/lib/friendlyError";
import { haptics } from "@/lib/haptics";
import { useTourTarget } from "@/hooks/useTourTarget";
import { CaptureButton } from "@/components/CaptureButton";
import Animated, {
  Extrapolation,
  interpolate,
  useAnimatedScrollHandler,
  useAnimatedStyle,
  useSharedValue,
} from "react-native-reanimated";
import { useUserLocation } from "@/hooks/useUserLocation";
import { formatUserType } from "@/lib/formatUserType";
import { DELETED_ACCOUNT_LABEL, excludeDeletedProfiles } from "@/lib/profiles";
import { reuseUnchangedPhotos, reuseUnchangedRows } from "@/lib/reuseUnchanged";
import { fetchSpotPhotos, type SpotPhoto } from "@/lib/spotPhotos";
import { supabase } from "@/lib/supabase";
import { Ionicons } from "@expo/vector-icons";
import { LinearGradient } from "expo-linear-gradient";
import { useFocusEffect, useRouter } from "expo-router";
import { useCallback, useRef, useState } from "react";
import {
  FlatList,
  Linking,
  RefreshControl,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

/** One row from the nearby_spots RPC, shown as a polaroid in "Spots near you". */
type NearbySpot = {
  id: string;
  title: string;
  best_time: string | null;
  photo_url: string | null;
};
/** One row from the nearby_photographers RPC, shown as a chip in "Photographers who've shot nearby". */
type Photographer = {
  id: string;
  username: string | null;
  full_name: string | null;
  avatar_url: string | null;
  user_type: string | null;
  photography_genres: string[] | null;
};
/**
 * Picks the best display name for a person, from either a FeedPost
 * (creator_* fields) or a Photographer (username / full_name).
 * Preference: username, then full name, then the fallback 'traveler'.
 * The `any` casts let one helper read both row shapes.
 */
function handle(
  p:
    | { creator_username?: string | null; creator_name?: string | null }
    | { username?: string | null; full_name?: string | null },
) {
  return (
    (p as any).creator_username ||
    (p as any).username ||
    (p as any).creator_name ||
    (p as any).full_name ||
    "traveler"
  );
}

/** Feed tab screen component (default export = the route). */
export default function FeedScreen() {
  const router = useRouter();
  const { session, profile } = useAuth();
  // Name used in the hero greeting ("Chase the light, <name>."). Despite the
  // variable name, the username is preferred over the first name.
  const firstName =
    profile?.username || profile?.full_name?.split(" ")[0] || "there";
  // `coords` feeds the golden-hour label; `refreshLocation` asks for
  // permission and returns the current position (or null if denied).
  const {
    coords,
    permissionDenied,
    refresh: refreshLocation,
  } = useUserLocation();
  const { unreadCount } = useNotifications();
  const insets = useSafeAreaInsets();
  const toast = useToast();
  // Live "GOLDEN HOUR / BLUE HOUR" countdown label for the hero, or null
  // until location and sun times are known.
  const goldenHourLabel = useGoldenHour(
    coords?.lat ?? null,
    coords?.lng ?? null,
  );
  // Ref the first-run tour uses to spotlight the camera FAB.
  const cameraFabRef = useTourTarget("feed-camera-fab");

  // Scroll-driven hero motion (UI thread). Clamped so pull-to-refresh's
  // negative offset doesn't push the hero around.
  const scrollY = useSharedValue(0);
  const onScroll = useAnimatedScrollHandler((e) => {
    scrollY.value = e.contentOffset.y;
  });
  const heroTextStyle = useAnimatedStyle(() => ({
    opacity: interpolate(scrollY.value, [0, 200], [1, 0], Extrapolation.CLAMP),
    transform: [{ translateY: interpolate(scrollY.value, [0, HERO_HEIGHT], [0, HERO_HEIGHT * 0.45], Extrapolation.CLAMP) }],
  }));
  const sunStyle = useAnimatedStyle(() => ({
    transform: [
      { translateY: interpolate(scrollY.value, [0, HERO_HEIGHT], [0, HERO_HEIGHT * 0.7], Extrapolation.CLAMP) },
      { scale: interpolate(scrollY.value, [0, HERO_HEIGHT], [1, 1.25], Extrapolation.CLAMP) },
    ],
    opacity: interpolate(scrollY.value, [0, HERO_HEIGHT * 0.8], [0.9, 0.35], Extrapolation.CLAMP),
  }));
  const compactStyle = useAnimatedStyle(() => ({
    opacity: interpolate(scrollY.value, [HERO_HEIGHT - 130, HERO_HEIGHT - 70], [0, 1], Extrapolation.CLAMP),
  }));

  // Data for the two horizontal strips and the main feed.
  // likedIds / savedIds are Sets of spot ids so each card can check
  // "did I like/save this?" in constant time.
  // genreFilter / timeFilter are the active FilterSheet choices (null = any).
  const [nearbySpots, setNearbySpots] = useState<NearbySpot[]>([]);
  const [photographers, setPhotographers] = useState<Photographer[]>([]);
  const [feed, setFeed] = useState<FeedPost[]>([]);
  // Every photo of each feed post, keyed by spot id, for the carousel.
  // Posts missing here (pre-multi-photo spots) fall back to photo_url.
  const [photosBySpot, setPhotosBySpot] = useState<Map<string, SpotPhoto[]>>(
    new Map(),
  );
  // Id of the latest loadFeed call, to drop out-of-order responses.
  const feedRequestRef = useRef(0);
  // True once the first feed has arrived: later focus refreshes run quietly
  // behind the posts already on screen instead of showing skeletons again.
  const hasLoadedRef = useRef(false);
  // When the nearby strips were last refreshed; they change slowly and need
  // GPS, so focus refreshes them at most every STRIPS_REFRESH_MS.
  const stripsLoadedAtRef = useRef(0);
  const [likedIds, setLikedIds] = useState<Set<string>>(new Set());
  const [savedIds, setSavedIds] = useState<Set<string>>(new Set());
  // Latest liked/saved sets for the stable toggle handlers below.
  const likedIdsRef = useRef(likedIds);
  likedIdsRef.current = likedIds;
  const savedIdsRef = useRef(savedIds);
  savedIdsRef.current = savedIds;
  const [genreFilter, setGenreFilter] = useState<string | null>(null);
  const [timeFilter, setTimeFilter] = useState<string | null>(null);
  // Mirror of the active filters for the focus reload below. That callback
  // is memoised on [session] only, so reading genreFilter/timeFilter state
  // there would see the values from when it was created (the initial nulls)
  // and reload the unfiltered feed while the badge still showed filters.
  // A ref always holds the latest value without re-creating the callback.
  const filtersRef = useRef<{ genre: string | null; time: string | null }>({
    genre: null,
    time: null,
  });
  // Explore ordering (SortChips). Recent is the default, matching the old
  // feed. Mirrored in a ref for the same stale-closure reason as filtersRef.
  const [sort, setSort] = useState<FeedSort>("recent");
  const [sortWindow, setSortWindow] = useState<FeedWindow>("week");
  const sortRef = useRef<{ sort: FeedSort; window: FeedWindow }>({
    sort: "recent",
    window: "week",
  });
  // Latest known coordinates, readable from the memoised focus callback.
  const coordsRef = useRef(coords);
  coordsRef.current = coords;
  const [filterSheetVisible, setFilterSheetVisible] = useState(false);
  const [loading, setLoading] = useState(true);
  // Only the Explore list is reloading (a sort/filter change), not the whole screen.
  const [feedLoading, setFeedLoading] = useState(false);
  // The latest Explore request failed: a banner with Retry shows above the list.
  const [feedError, setFeedError] = useState(false);

  /**
   * Fetches up to 30 posts from the explore_spots RPC with the current sort
   * and the given filters (null means "no filter"), then all their photos in
   * one more request, and replaces the feed. On error the current feed is
   * left as-is.
   * @param loc Coordinates for the Nearby sort; ignored by the others.
   */
  async function loadFeed(
    genre: string | null,
    time: string | null,
    loc: { lat: number; lng: number } | null = coordsRef.current,
  ): Promise<"ok" | "stale" | "error"> {
    // Quick sort/filter changes can resolve out of order (there are two
    // awaits here); only the newest request may replace the feed.
    const request = ++feedRequestRef.current;
    const { sort: s, window: w } = sortRef.current;
    const { data, error } = await supabase.rpc("explore_spots", {
      p_sort: s,
      p_genre: genre,
      p_time: time,
      p_window: sortUsesWindow(s) ? w : "all",
      p_lat: loc?.lat ?? null,
      p_lng: loc?.lng ?? null,
      p_limit: 30,
    });
    if (request !== feedRequestRef.current) return "stale";
    if (error || !data) {
      setFeedError(true);
      setFeedLoading(false);
      return "error";
    }
    const posts = data as FeedPost[];
    const photos = await fetchSpotPhotos(posts.map((p) => p.id));
    if (request !== feedRequestRef.current) return "stale";
    // Whichever request is newest (a chip tap or a focus reload) clears the
    // Explore skeleton, so it can't be left up by a superseded call.
    setFeedError(false);
    setFeedLoading(false);
    hasLoadedRef.current = true;
    // Keep the previous object for anything that didn't change, so the
    // memoized FeedPostCards for those posts don't re-render on a refresh.
    setPhotosBySpot((prev) => reuseUnchangedPhotos(prev, photos));
    setFeed((prev) => reuseUnchangedRows(prev, posts));
    return "ok";
  }

  /**
   * Location for the Nearby sort without ever throwing: refreshLocation can
   * reject (GPS off, timeout), and an unhandled rejection here would leave
   * the skeletons up for good.
   */
  async function safeLocation() {
    try {
      return await refreshLocation();
    } catch {
      return null;
    }
  }

  /**
   * Reloads the Explore list after a sort or filter change, with its own
   * skeleton. loadFeed clears the skeleton only for the newest request, so
   * tapping two chips quickly can't show the first chip's results under the
   * second.
   */
  async function reloadExplore() {
    setFeedLoading(true);
    const { genre, time } = filtersRef.current;
    const loc =
      sortRef.current.sort === "nearby"
        ? ((await safeLocation()) ?? coordsRef.current)
        : coordsRef.current;
    await loadFeed(genre, time, loc);
  }

  /**
   * Reloads everything: the feed, liked/saved ids, location and (at most every
   * STRIPS_REFRESH_MS, or always when `force`) the nearby strips. Runs on every
   * focus, and with force=true from pull-to-refresh.
   * useCallback keeps the identity stable so useFocusEffect only re-subscribes
   * when `session` changes.
   */
  const loadAll = useCallback(
    async (force = false) => {
        if (force) stripsLoadedAtRef.current = 0;
        // Skeletons only on the very first load; afterwards the refresh runs
        // behind the posts already showing.
        if (!hasLoadedRef.current) setLoading(true);
        // Batch of independent requests to run concurrently (house pattern,
        // see .claude/rules/react-native.md), starting with the feed itself.
        // Location is requested once and shared: the Nearby sort waits for it,
        // every other sort loads straight away.
        const locPromise = safeLocation();
        const { genre, time } = filtersRef.current;
        const feedTask =
          sortRef.current.sort === "nearby"
            ? locPromise.then((l) => loadFeed(genre, time, l))
            : loadFeed(genre, time);
        // Posts appear as soon as they arrive, without waiting for GPS or the
        // nearby strips below.
        feedTask.then(() => setLoading(false));
        const tasks: PromiseLike<any>[] = [feedTask];
        // The signed-in user's liked and saved spot ids, so the heart and
        // bookmark icons render in the right state.
        if (session) {
          tasks.push(
            supabase
              .from("spot_likes")
              .select("spot_id")
              .eq("user_id", session.user.id)
              .then(({ data }) =>
                setLikedIds(new Set((data ?? []).map((l) => l.spot_id))),
              ),
            supabase
              .from("saved_spots")
              .select("spot_id")
              .eq("user_id", session.user.id)
              .then(({ data }) =>
                setSavedIds(new Set((data ?? []).map((s) => s.spot_id))),
              ),
          );
        }
        // Location runs alongside the batch; its result is the first element.
        const [loc] = await Promise.all([locPromise, ...tasks]);
        // The nearby strips need coordinates, so they only load once location
        // is known. If permission was denied, the strips keep their old data
        // (empty on first load) and are simply not rendered.
        if (loc && Date.now() - stripsLoadedAtRef.current > STRIPS_REFRESH_MS) {
          stripsLoadedAtRef.current = Date.now();
          const [nearbyRes, peopleRes] = await Promise.all([
            supabase.rpc("nearby_spots", {
              lat: loc.lat,
              long: loc.lng,
              radius_km: 30,
            }),
            supabase.rpc("nearby_photographers", {
              lat: loc.lat,
              long: loc.lng,
              radius_km: 30,
            }),
          ]);
          // Keep the filmstrip short: only the first 6 nearby spots.
          if (nearbyRes.data)
            setNearbySpots((nearbyRes.data as NearbySpot[]).slice(0, 6));
          // Drop deleted/anonymised accounts; nearby_photographers doesn't
          // filter them itself (see lib/profiles.ts).
          if (peopleRes.data)
            setPhotographers(
              await excludeDeletedProfiles(peopleRes.data as Photographer[]),
            );
        }
        setLoading(false);
    },
    // safeLocation and loadFeed only read refs, so they can't go stale;
    // listing them would re-create this on every render and re-fire the focus
    // effect. [session] is the real dependency, as it was before the extract.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [session],
  );

  // Reload each time the Feed tab gains focus (see file header).
  useFocusEffect(
    useCallback(() => {
      loadAll();
    }, [loadAll]),
  );

  // Pull-to-refresh: same reload, plus the nearby strips regardless of age.
  const [refreshing, setRefreshing] = useState(false);
  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    await loadAll(true);
    setRefreshing(false);
  }, [loadAll]);

  /**
   * Called by FilterSheet's Apply button. Stores the new filters (in state
   * for the badge, in filtersRef for later focus reloads) and reloads the
   * feed with them straight away (the values are passed in directly because
   * the state updates above haven't applied yet).
   */
  function applyFilters(genre: string | null, time: string | null) {
    filtersRef.current = { genre, time };
    setGenreFilter(genre);
    setTimeFilter(time);
    reloadExplore();
  }

  /**
   * Sort chip or time-window change: store it (state for the chips, ref for
   * focus reloads) and reload. Nearby fetches a fresh fix (and shows the
   * permission prompt the first time).
   */
  function applySort(nextSort: FeedSort, nextWindow: FeedWindow) {
    sortRef.current = { sort: nextSort, window: nextWindow };
    setSort(nextSort);
    setSortWindow(nextWindow);
    reloadExplore();
  }

  /**
   * Likes or unlikes a post optimistically: flips the heart and adjusts the
   * like count in local state first, then writes to the spot_likes table.
   * If the write fails, the same flip is applied again to undo it, so the
   * screen never shows a like that didn't save.
   */
  const toggleLike = useCallback(
    async (post: FeedPost) => {
      if (!session) return;
      const isLiked = likedIdsRef.current.has(post.id);
      // Flips the heart and count in the given direction. Copy the Set before
      // changing it: React only re-renders when state is replaced with a new
      // object, not mutated in place.
      const apply = (liked: boolean) => {
        setLikedIds((prev) => {
          const next = new Set(prev);
          if (liked) next.add(post.id);
          else next.delete(post.id);
          return next;
        });
        setFeed((prev) =>
          prev.map((p) =>
            p.id === post.id
              ? { ...p, like_count: p.like_count + (liked ? 1 : -1) }
              : p,
          ),
        );
      };
      haptics.toggle();
      apply(!isLiked);
      const { error } = isLiked
        ? await supabase
            .from("spot_likes")
            .delete()
            .eq("spot_id", post.id)
            .eq("user_id", session.user.id)
        : await supabase
            .from("spot_likes")
            .insert({ spot_id: post.id, user_id: session.user.id });
      // Roll back to the original state if the database rejected the write,
      // and say so: a heart that silently un-fills reads as a glitch.
      if (error) {
        apply(isLiked);
        toast.error(friendlyError(error, "Couldn't save your like. Try again."));
      }
    },
    [session, toast],
  );

  /**
   * Saves or unsaves a spot (the bookmark), optimistically, via the
   * saved_spots table. Same pattern as toggleLike, without a count to adjust.
   */
  const toggleSave = useCallback(
    async (spotId: string) => {
      if (!session) return;
      const isSaved = savedIdsRef.current.has(spotId);
      const apply = (saved: boolean) =>
        setSavedIds((prev) => {
          const next = new Set(prev);
          if (saved) next.add(spotId);
          else next.delete(spotId);
          return next;
        });
      haptics.toggle();
      apply(!isSaved);
      const { error } = isSaved
        ? await supabase
            .from("saved_spots")
            .delete()
            .eq("spot_id", spotId)
            .eq("user_id", session.user.id)
        : await supabase
            .from("saved_spots")
            .insert({ spot_id: spotId, user_id: session.user.id });
      if (error) {
        apply(isSaved);
        toast.error(friendlyError(error, "Couldn't update your saved spots. Try again."));
      } else if (!isSaved) {
        toast.show("Saved. You'll find it in Profile, under Saved.");
      }
    },
    [session, toast],
  );

  // Navigation handlers for the cards, stable so React.memo can skip rows.
  const openSpot = useCallback(
    (spotId: string) =>
      router.push({ pathname: "/spot/[id]", params: { id: spotId } }),
    [router],
  );
  const openProfile = useCallback(
    (userId: string) =>
      router.push({ pathname: "/user/[id]", params: { id: userId } }),
    [router],
  );
  const openLikers = useCallback(
    (spotId: string) =>
      router.push({ pathname: "/spot-likes/[id]", params: { id: spotId } }),
    [router],
  );

  const renderPost = useCallback(
    ({ item }: { item: FeedPost }) => (
      <FeedPostCard
        post={item}
        name={item.creator_deleted ? DELETED_ACCOUNT_LABEL : handle(item)}
        photos={photosBySpot.get(item.id)}
        isLiked={likedIds.has(item.id)}
        isSaved={savedIds.has(item.id)}
        onLike={toggleLike}
        onSave={toggleSave}
        onOpenSpot={openSpot}
        onOpenProfile={openProfile}
        onOpenLikers={openLikers}
      />
    ),
    [
      photosBySpot,
      likedIds,
      savedIds,
      toggleLike,
      toggleSave,
      openSpot,
      openProfile,
      openLikers,
    ],
  );

  // Hero subline: honest about what we know. Never "0 spots nearby".
  const nearbyCount = nearbySpots.length;
  const tagline = !coords
    ? permissionDenied
      ? "Turn on location to see what's shootable near you."
      : "Finding the light near you…"
    : nearbyCount === 0
      ? "No spots pinned near you yet. Be the first to add one."
      : goldenHourLabel?.active
        ? `${nearbyCount} ${nearbyCount === 1 ? "spot" : "spots"} nearby ${nearbyCount === 1 ? "is" : "are"} catching it right now.`
        : `${nearbyCount} ${nearbyCount === 1 ? "spot" : "spots"} within 30 km to plan your next shot.`;

  // Number shown on the Filters button badge (0, 1 or 2 active filters).
  const activeFilterCount = (genreFilter ? 1 : 0) + (timeFilter ? 1 : 0);

  // The whole screen is one vertical FlatList: the hero and horizontal
  // strips are its ListHeaderComponent, so everything scrolls together while
  // the feed rows stay virtualised. ListEmptyComponent (the "no posts"
  // message) only shows once loading has finished, so it doesn't flash
  // underneath the skeletons.
  return (
    <ScreenBackground>
      <Animated.FlatList
        data={feed}
        keyExtractor={(item) => item.id}
        contentContainerStyle={{ paddingBottom: 110 }}
        showsVerticalScrollIndicator={false}
        onScroll={onScroll}
        scrollEventThrottle={16}
        // Each post is a tall photo card: render a few up front, keep a
        // small window around the viewport, and let Android drop off-screen
        // views.
        initialNumToRender={3}
        maxToRenderPerBatch={3}
        windowSize={7}
        removeClippedSubviews={Platform.OS === "android"}
        ListHeaderComponent={
          <View>
            {/* Hero: sunset gradient, a "sun" disc and the greeting. On
                scroll the content drifts up slower than the list (parallax),
                fades, and the sun sinks: the hero "sets" as you scroll. */}
            <View style={styles.hero}>
              <LinearGradient
                colors={theme.gradient.sunsetHero}
                locations={[0, 0.45, 0.8, 1]}
                start={{ x: 0.2, y: 0 }}
                end={{ x: 0.5, y: 1 }}
                style={StyleSheet.absoluteFill}
              />
              <Animated.View style={[styles.sun, sunStyle]} />
              {/* Greeting. The eyebrow switches to a moon icon and blue color
                  during blue hour, and falls back to a static label until
                  useGoldenHour has a value. */}
              <Animated.View style={[styles.heroText, heroTextStyle]}>
                <View style={styles.eyebrowRow}>
                  <Ionicons
                    name={goldenHourLabel?.kind === "blue" ? "moon" : "sunny"}
                    size={12}
                    color={
                      goldenHourLabel?.kind === "blue"
                        ? theme.color.blueHourLight
                        : theme.color.gold
                    }
                  />
                  <Text
                    style={[
                      styles.eyebrow,
                      goldenHourLabel?.kind === "blue" && styles.eyebrowBlue,
                    ]}
                  >
                    {goldenHourLabel?.label ?? "GOLDEN HOUR · BLUE HOUR"}
                  </Text>
                </View>
                <Text style={styles.headline}>
                  Chase the <Text style={styles.headlineBold}>light</Text>,
                  {"\n"}
                  {firstName}.
                </Text>
                <Text style={styles.tagline}>{tagline}</Text>
              </Animated.View>
            </View>

            {/* "Spots near you": horizontal filmstrip of polaroids, tilted
                alternately left/right. Hidden when there are none. */}
            {nearbySpots.length > 0 && (
              <View style={styles.section}>
                <Text style={styles.sectionTitle}>Spots near you</Text>
                <FlatList
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  data={nearbySpots}
                  keyExtractor={(i) => i.id}
                  contentContainerStyle={styles.filmstrip}
                  renderItem={({ item, index }) => (
                    <Pressable
                      onPress={() =>
                        router.push({
                          pathname: "/spot/[id]",
                          params: { id: item.id },
                        })
                      }
                      accessibilityRole="button"
                      accessibilityLabel={
                        item.best_time
                          ? `${item.title}, best at ${item.best_time}`
                          : item.title
                      }
                      style={({ pressed }) => pressed && styles.pressed}
                    >
                      <PolaroidCard
                        title={item.title}
                        meta={item.best_time || ""}
                        distance=""
                        rotate={index % 2 === 0 ? -3 : 2}
                        photoUrl={item.photo_url}
                      />
                    </Pressable>
                  )}
                />
              </View>
            )}

            {/* "Photographers who've shot nearby": people with a spot posted
                near the user (not people physically near them now), closest
                first. Chips link to public profiles; the tag shows their
                first genre, else their formatted user type. */}
            {photographers.length > 0 && (
              <View style={styles.section}>
                <Text style={styles.sectionTitle}>
                  Photographers who&apos;ve shot nearby
                </Text>
                <FlatList
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  data={photographers}
                  keyExtractor={(i) => i.id}
                  contentContainerStyle={styles.peopleRow}
                  renderItem={({ item }) => (
                    <Pressable
                      style={({ pressed }) => [
                        styles.personChip,
                        pressed && styles.pressed,
                      ]}
                      accessibilityRole="button"
                      accessibilityLabel={`${handle(item)}. Open profile`}
                      onPress={() =>
                        router.push({
                          pathname: "/user/[id]",
                          params: { id: item.id },
                        })
                      }
                    >
                      <Avatar uri={item.avatar_url} label={handle(item)} size={32} />
                      <View>
                        <Text style={styles.personName}>{handle(item)}</Text>
                        <Text style={styles.personTag}>
                          {item.photography_genres?.[0] ??
                            formatUserType(item.user_type) ??
                            ""}
                        </Text>
                      </View>
                    </Pressable>
                  )}
                />
              </View>
            )}

            {/* "Explore" header with the Filters button and active-filter count */}
            <View style={styles.section}>
              <View style={styles.exploreHeader}>
                <Text style={styles.sectionTitle}>Explore</Text>
                <Pressable
                  onPress={() => setFilterSheetVisible(true)}
                  style={({ pressed }) => [
                    styles.filterBtn,
                    pressed && styles.pressed,
                  ]}
                  hitSlop={6}
                  accessibilityRole="button"
                  accessibilityLabel={
                    activeFilterCount > 0
                      ? `Filters, ${activeFilterCount} active`
                      : "Filters"
                  }
                >
                  <Ionicons
                    name="options-outline"
                    size={16}
                    color={theme.color.gold}
                  />
                  <Text style={styles.filterBtnText}>Filters</Text>
                  {activeFilterCount > 0 && (
                    <View style={styles.filterBadge}>
                      <Text style={styles.filterBadgeText}>
                        {activeFilterCount}
                      </Text>
                    </View>
                  )}
                </Pressable>
              </View>
            </View>
            <SortChips
              sort={sort}
              window={sortWindow}
              onChangeSort={(s) => applySort(s, sortWindow)}
              onChangeWindow={(w) => applySort(sort, w)}
            />
            {/* Error state: the list below may be from an earlier request, so say so and offer Retry. */}
            {feedError && !feedLoading && (
              <View style={styles.feedErrorBox}>
                <Text style={styles.feedErrorText}>
                  Couldn&apos;t load these spots. Check your connection.
                </Text>
                <Button
                  label="Retry"
                  variant="secondary"
                  size="sm"
                  onPress={reloadExplore}
                  accessibilityLabel="Retry loading spots"
                />
              </View>
            )}
            {/* Loading state: two skeleton posts under the header */}
            {(loading || feedLoading) && (
              <>
                <FeedPostSkeleton />
                <FeedPostSkeleton />
              </>
            )}
          </View>
        }
        renderItem={renderPost}
        ListEmptyComponent={
          !loading && !feedLoading && !feedError ? (
            sort === "nearby" && !coords ? (
              // Once denied, asking again does nothing, so send the user to Settings instead.
              <EmptyState
                icon="location-outline"
                message={
                  permissionDenied
                    ? "Location access is off for Wanderlens. Allow it in Settings to see spots near you."
                    : "Turn on location to see spots near you."
                }
                actionLabel={permissionDenied ? "Open Settings" : "Use my location"}
                onAction={() =>
                  permissionDenied
                    ? Linking.openSettings()
                    : applySort("nearby", sortWindow)
                }
              />
            ) : (
              <EmptyState
                icon={activeFilterCount > 0 ? "options-outline" : "images-outline"}
                message={emptyMessage(sort, sortWindow, activeFilterCount > 0)}
                {...emptyAction(sort, activeFilterCount > 0, {
                  clearFilters: () => applyFilters(null, null),
                  addSpot: () => router.push("/add-spot"),
                  findPeople: () => router.push("/connect"),
                })}
              />
            )
          ) : null
        }
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            tintColor={theme.color.gold}
            colors={[theme.color.gold]}
            progressBackgroundColor={theme.color.surface}
          />
        }
      />
      {/* Bottom sheet for choosing genre / time-of-day filters */}
      <FilterSheet
        visible={filterSheetVisible}
        onClose={() => setFilterSheetVisible(false)}
        genre={genreFilter}
        time={timeFilter}
        onApply={applyFilters}
      />

      {/* Camera FAB: opens the spot camera in standalone mode. collapsable
          is false so Android keeps a real native view for the tour to measure. */}
      <CaptureButton ref={cameraFabRef} style={styles.fab} />

      {/* Compact header: fades in once the hero has scrolled away, so the
          screen keeps a name and the light label at the top. */}
      <Animated.View
        style={[styles.compactBar, { height: insets.top + 56, paddingTop: insets.top }, compactStyle]}
        pointerEvents="none"
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
      >
        <Text style={styles.compactTitle}>Wanderlens</Text>
        {goldenHourLabel && (
          <Text style={[styles.compactLabel, goldenHourLabel.kind === "blue" && styles.eyebrowBlue]}>
            {goldenHourLabel.label}
          </Text>
        )}
      </Animated.View>
      {/* The bell stays put, top-right, over both the hero and the compact header. */}
      <IconButton
        icon="notifications-outline"
        variant="scrim"
        iconSize={20}
        badge={unreadCount}
        onPress={() => router.push("/notifications")}
        accessibilityLabel="Notifications"
        style={[styles.bellBtn, { top: insets.top + 6 }]}
      />
    </ScreenBackground>
  );
}

// Styles use design tokens (colors, fonts, radii) from constants/theme.ts.
// How often a focus may refresh the nearby strips (they need GPS and change slowly).
const STRIPS_REFRESH_MS = 2 * 60 * 1000;
// Height of the sunset hero; the scroll animations are measured against it.
const HERO_HEIGHT = 320;

/** Empty-state copy for the Explore list, per sort, in the app's voice. */
function emptyMessage(sort: FeedSort, window: FeedWindow, filtered: boolean) {
  if (filtered)
    return "No posts match this filter yet. Try a different genre or time of day.";
  const period =
    window === "week" ? "this week" : window === "month" ? "this month" : "yet";
  switch (sort) {
    case "nearby":
      return "No spots within 100 km yet. Be the first to add one.";
    case "liked":
      return `Nothing has been liked ${period}. Tap the heart on a spot you love.`;
    case "discussed":
      return `No conversations ${period}. Comment on a spot to start one.`;
    case "for_you":
      return "Nothing here yet. Connect with photographers and add your genres to tune this.";
    default:
      return "No spots yet. Be the first to share one.";
  }
}

/** The button that fills each Explore empty state. */
function emptyAction(
  sort: FeedSort,
  filtered: boolean,
  go: { clearFilters: () => void; addSpot: () => void; findPeople: () => void },
): { actionLabel?: string; onAction?: () => void } {
  if (filtered) return { actionLabel: "Clear filters", onAction: go.clearFilters };
  if (sort === "for_you") return { actionLabel: "Find photographers", onAction: go.findPeople };
  if (sort === "liked" || sort === "discussed") return {};
  return { actionLabel: "Add a spot", onAction: go.addSpot };
}

const styles = StyleSheet.create({
  // Hero, bell / photo-styles buttons, greeting
  hero: { height: HERO_HEIGHT, overflow: "hidden" },
  sun: {
    position: "absolute",
    top: 64,
    right: 52,
    width: 64,
    height: 64,
    borderRadius: theme.radius.pill,
    backgroundColor: theme.color.gold,
    opacity: 0.9,
  },
  bellBtn: { position: "absolute", right: 16 },
  heroText: { position: "absolute", left: 26, right: 26, bottom: 26 },
  eyebrowRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    marginBottom: 8,
  },
  eyebrow: {
    fontFamily: theme.font.mono,
    fontSize: theme.type.micro,
    letterSpacing: 1,
    color: theme.color.gold,
  },
  eyebrowBlue: { color: theme.color.blueHourLight },
  headline: {
    fontFamily: theme.font.displayItalic,
    fontSize: theme.type.display,
    lineHeight: 34,
    color: theme.color.cream,
  },
  headlineBold: { fontFamily: theme.font.display },
  tagline: {
    marginTop: 10,
    fontSize: theme.type.small,
    color: theme.color.creamDim,
    fontFamily: theme.font.bodyRegular,
  },
  // Section headers and the Filters button
  section: { paddingHorizontal: 24, paddingTop: 24 },
  sectionTitle: {
    fontFamily: theme.font.display,
    fontSize: theme.type.title,
    color: theme.color.cream,
  },
  exploreHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 4,
  },
  filterBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    borderWidth: 1,
    borderColor: theme.color.surface2,
    backgroundColor: theme.color.surface,
    borderRadius: theme.radius.pill,
    paddingVertical: 7,
    paddingHorizontal: 13,
  },
  filterBtnText: {
    fontFamily: theme.font.body,
    fontSize: theme.type.small,
    color: theme.color.gold,
  },
  filterBadge: {
    backgroundColor: theme.color.gold,
    borderRadius: theme.radius.pill,
    minWidth: 18,
    height: 18,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 4,
  },
  filterBadgeText: {
    fontFamily: theme.font.body,
    fontSize: theme.type.micro,
    color: theme.color.dusk,
  },
  // Horizontal strips: spot filmstrip and photographer chips
  filmstrip: { gap: 14, paddingBottom: 6, marginTop: 12 },
  peopleRow: { gap: 12, paddingBottom: 6, marginTop: 12 },
  personChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 9,
    backgroundColor: theme.color.surface,
    borderWidth: 1,
    borderColor: theme.color.surface2,
    borderRadius: theme.radius.pill,
    paddingVertical: 7,
    paddingHorizontal: 14,
    paddingLeft: 7,
  },
  personName: {
    fontFamily: theme.font.body,
    fontSize: theme.type.small,
    color: theme.color.cream,
  },
  personTag: {
    fontFamily: theme.font.bodyRegular,
    fontSize: theme.type.micro,
    color: theme.color.muted,
    marginTop: 1,
  },
  // Feed post card
  // Error banner, camera FAB position, pressed feedback
  feedErrorBox: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    marginHorizontal: 20,
    marginTop: 12,
    padding: 12,
    borderRadius: theme.radius.md,
    backgroundColor: theme.color.surface,
  },
  feedErrorText: {
    flex: 1,
    fontFamily: theme.font.bodyRegular,
    fontSize: theme.type.small,
    color: theme.color.cream,
  },
  fab: { position: "absolute", right: 20, bottom: 24 },
  pressed: { opacity: 0.75 },
  compactBar: { position: "absolute", top: 0, left: 0, right: 0, paddingHorizontal: 20, justifyContent: "center", backgroundColor: theme.color.surface, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: theme.color.surface2 },
  compactTitle: { fontFamily: theme.font.display, fontSize: theme.type.title, color: theme.color.gold },
  compactLabel: { fontFamily: theme.font.mono, fontSize: theme.type.micro, letterSpacing: 1, color: theme.color.gold, marginTop: 1 },
});
