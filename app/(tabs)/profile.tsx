/**
 * Route: /profile, the Profile tab: the signed-in user's own profile.
 *
 * Purpose: shows the user's banner, avatar, name, bio, tags, genres, a stats
 * row (Captures · Connections · Countries) and a 3-column polaroid grid of
 * the spots they have posted ("Captures", captioned with each spot's title).
 * Offers Edit / Share / Saved buttons and a menu with Photo styles, Notes,
 * the app tour and Settings. Sign out and Delete account live in Settings
 * (app/settings.tsx), away from everyday actions. Reachable under guard 2
 * in app/_layout.tsx. Other people's profiles are shown by app/user/[id].tsx.
 *
 * How it works:
 * - Profile fields come from AuthProvider (useAuth), not a fetch here; the
 *   edit-profile screen refreshes that context after saving.
 * - The user's own spots and their accepted-connection count are read on
 *   every focus (and on pull-to-refresh), in parallel. Countries are the
 *   distinct place_country values of those spots.
 * - Tapping a type/style/genre/place tag opens TagInfoModal explaining it.
 */
import { useState, useCallback } from 'react';
import { View, Text, Pressable, StyleSheet, FlatList, RefreshControl } from 'react-native';
import { Image } from 'expo-image';
import { useRouter, useFocusEffect } from 'expo-router';
import { LinearGradient } from 'expo-linear-gradient';
import { supabase } from '@/lib/supabase';
import { theme } from '@/constants/theme';
import { useAuth } from '@/context/AuthProvider';
import { ImageViewer } from '@/components/ImageViewer';
import { TagInfoModal } from '@/components/TagInfoModal';
import { ShareProfileModal } from '@/components/ShareProfileModal';
import { ActionSheet } from '@/components/ActionSheet';
import { flagEmoji, COUNTRIES } from '@/constants/countries';
import { ScreenBackground } from '@/components/ScreenBackground';
import { PolaroidGridItem, rotationFor } from '@/components/PolaroidGridItem';
import { PolaroidGridSkeleton } from '@/components/skeletons/PolaroidGridSkeleton';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTour } from '@/context/TourProvider';
import { TripStatusLine } from '@/components/TripStatusLine';
import { Button } from '@/components/Button';
import { EmptyState, ErrorState } from '@/components/EmptyState';
import { IconButton } from '@/components/IconButton';
import { spotHref } from '@/lib/spotLinks';

/** One of the user's own spots, as selected from the `spots` table for the grid. */
// spot_photos is PostgREST's embedded count: one `{ count }` element (0 for spots posted before multi-photo).
type MySpot = { id: string; title: string; photo_url: string | null; genre: string | null; place_country: string | null; spot_photos: { count: number }[] };

/**
 * Turns the profile's user_type value into a display label, or null when
 * unset/unknown. A local copy; other screens import lib/formatUserType.ts.
 */
function formatUserType(type: string | null) {
  if (type === 'both') return 'Traveler & Photographer';
  if (type === 'traveler') return 'Traveler';
  if (type === 'photographer') return 'Photographer';
  return null;
}

/** Profile tab screen component (default export = the route). */
export default function ProfileScreen() {
  const router = useRouter();
  const { session, profile } = useAuth();
  const insets = useSafeAreaInsets();
  // Lets the "App tour" menu item replay the first-run tour.
  const { startTour } = useTour();
  // mySpots/loading: the Captures grid. The rest control overlays:
  // viewerUri (full-screen image, null = closed), infoTag (tag explainer,
  // null = closed), the share-profile modal and the menu action sheet.
  const [mySpots, setMySpots] = useState<MySpot[]>([]);
  const [loading, setLoading] = useState(true);
  const [viewerUri, setViewerUri] = useState<string | null>(null);
  const [infoTag, setInfoTag] = useState<string | null>(null);
  const [shareVisible, setShareVisible] = useState(false);
  const [menuVisible, setMenuVisible] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  // Accepted connections, for the stats row (null until loaded).
  const [connectionCount, setConnectionCount] = useState<number | null>(null);

  // Load the user's own spots, newest first. Runs on every focus, so a newly
  // added or deleted spot is reflected after returning here, and on pull-to-refresh.
  const loadSpots = useCallback(async () => {
    if (!session) return;
    const me = session.user.id;
    const [{ data, error }, { count }] = await Promise.all([
      supabase
        .from('spots')
        .select('id, title, photo_url, genre, place_country, spot_photos(count)')
        .eq('created_by', me)
        .order('created_at', { ascending: false }),
      // head: true returns only the count, no rows.
      supabase
        .from('connections')
        .select('id', { count: 'exact', head: true })
        .or(`requester_id.eq.${me},recipient_id.eq.${me}`)
        .eq('status', 'accepted'),
    ]);
    if (!error && data) setMySpots(data as MySpot[]);
    if (count != null) setConnectionCount(count);
    setLoadError(!!error);
    setLoading(false);
  }, [session]);

  useFocusEffect(useCallback(() => { loadSpots(); }, [loadSpots]));

  async function onRefresh() {
    setRefreshing(true);
    await loadSpots();
    setRefreshing(false);
  }

  // Distinct countries across your spots (spots posted before place details existed have none).
  const countryCount = new Set(mySpots.map((s) => s.place_country?.trim().toLowerCase()).filter(Boolean)).size;

  const initial = profile?.full_name?.charAt(0)?.toUpperCase() || '?';
  const typeLabel = formatUserType(profile?.user_type ?? null);
  const countryCode = COUNTRIES.find((c) => c.name === profile?.country)?.code;

  // One 3-column FlatList: the whole profile header is its
  // ListHeaderComponent and the Captures grid is its rows, so the page
  // scrolls as one. Each grid cell is a tilted PolaroidGridItem
  // (rotationFor(index) sets its tilt) that opens /spot/[id] on tap.
  // The modals and menu sit outside the list.
  return (
    <>
      <ScreenBackground>
        <FlatList
          style={styles.root}
          data={mySpots}
          keyExtractor={(item) => item.id}
          numColumns={3}
          contentContainerStyle={{ paddingBottom: 110 }}
          ListHeaderComponent={
            <View>
              {/* Banner: the user's image (tap to enlarge) or a gradient
                  fallback, a scrim fading into the page, and the menu button. */}
              <View style={styles.banner}>
                {profile?.banner_url ? (
                  <Pressable accessibilityRole="imagebutton" accessibilityLabel="Your banner photo. View full screen" onPress={() => setViewerUri(profile.banner_url)} style={StyleSheet.absoluteFill}>
                    <Image source={{ uri: profile.banner_url }} style={StyleSheet.absoluteFill} contentFit="cover" accessibilityLabel="Your banner photo" />
                  </Pressable>
                ) : (
                  <LinearGradient colors={theme.gradient.sunsetBanner} style={StyleSheet.absoluteFill} />
                )}
                <LinearGradient colors={['transparent', theme.color.dusk]} style={styles.bannerScrim} />
                <IconButton icon="menu" variant="scrim" iconSize={20} onPress={() => setMenuVisible(true)} accessibilityLabel="Menu: photo styles, notes, settings" style={[styles.menuIcon, { top: insets.top + 12 }]} />
              </View>

              {/* Identity: avatar overlapping the banner, name, @username,
                  country with flag, and bio */}
              <View style={styles.header}>
                <Pressable onPress={() => profile?.avatar_url && setViewerUri(profile.avatar_url)} style={styles.avatar}>
                  {profile?.avatar_url ? <Image source={{ uri: profile.avatar_url }} style={styles.avatarImage} contentFit="cover" accessibilityLabel="Your profile photo" /> : <Text style={styles.avatarText}>{initial}</Text>}
                </Pressable>

                <Text style={styles.name}>{profile?.full_name || 'Traveler'}</Text>
                {profile?.username ? <Text style={styles.username}>@{profile.username}</Text> : null}
                {profile?.country && <Text style={styles.country}>{countryCode ? flagEmoji(countryCode) : ''} {profile.country}</Text>}
                {profile?.bio ? <Text style={styles.bio}>{profile.bio}</Text> : null}
                {/* Upcoming / current / last trip (set in Edit Profile; drives Connect's trip matching). */}
                <TripStatusLine destinations={profile?.trip_destinations ?? null} startDate={profile?.trip_start_date ?? null} endDate={profile?.trip_end_date ?? null} />

                {/* Tags: user type and travel style open TagInfoModal; home city is display-only */}
                <View style={styles.tagsRow}>
                  {typeLabel && (
                    <Pressable onPress={() => setInfoTag(profile?.user_type ?? null)} style={styles.tag} accessibilityRole="button" accessibilityHint="Explains this tag">
                      <Text style={styles.tagText}>{typeLabel}</Text>
                    </Pressable>
                  )}
                  {profile?.travel_style && (
                    <Pressable onPress={() => setInfoTag(profile.travel_style)} style={styles.tag} accessibilityRole="button" accessibilityHint="Explains this tag">
                      <Text style={styles.tagText}>{profile.travel_style}</Text>
                    </Pressable>
                  )}
                  {profile?.home_city && <View style={styles.tag}><Text style={styles.tagText}>📍 {profile.home_city}</Text></View>}
                </View>

                {/* Photography genres (gold chips) and place interests (purple
                    chips); each opens TagInfoModal */}
                {!!profile?.photography_genres?.length && (
                  <View style={styles.genreRow}>
                    {profile.photography_genres.map((g) => (
                      <Pressable key={g} onPress={() => setInfoTag(g)} style={styles.genreChip} accessibilityRole="button" accessibilityHint="Explains this genre">
                        <Text style={styles.genreChipText}>{g}</Text>
                      </Pressable>
                    ))}
                  </View>
                )}
                {!!profile?.place_interests?.length && (
                  <View style={styles.genreRow}>
                    {profile.place_interests.map((p) => (
                      <Pressable key={p} onPress={() => setInfoTag(p)} style={styles.placeChip} accessibilityRole="button" accessibilityHint="Explains this place type">
                        <Text style={styles.placeChipText}>{p}</Text>
                      </Pressable>
                    ))}
                  </View>
                )}

                {/* Stats: what you've shot, who you've met, where you've been. */}
                <View style={styles.stats}>
                  <Stat value={mySpots.length} label="Captures" />
                  <View style={styles.statDivider} />
                  <Stat
                    value={connectionCount}
                    label="Connections"
                    onPress={() => router.push({ pathname: '/connect', params: { segment: 'Connections' } })}
                  />
                  <View style={styles.statDivider} />
                  <Stat value={countryCount} label={countryCount === 1 ? 'Country' : 'Countries'} />
                </View>

                {/* Edit profile, share (QR modal), and saved spots */}
                <View style={styles.actionsRow}>
                  <Button label="Edit" icon="create-outline" variant="secondary" size="sm" haptic={false} style={styles.actionBtn} onPress={() => router.push('/edit-profile')} accessibilityLabel="Edit profile" />
                  <Button label="Share" icon="share-social-outline" variant="secondary" size="sm" haptic={false} style={styles.actionBtn} onPress={() => setShareVisible(true)} accessibilityLabel="Share profile" />
                  <Button label="Saved" icon="bookmark-outline" variant="secondary" size="sm" haptic={false} style={styles.actionBtn} onPress={() => router.push('/saved')} accessibilityLabel="Saved spots" />
                </View>

                {/* Captures section heading, with a skeleton grid while loading */}
                <View style={styles.divider} />
                <Text style={styles.sectionEyebrow}>GALLERY</Text>
                <View style={styles.sectionTitleRow}>
                  <Text style={styles.sectionTitle}>Captures</Text>
                  <Text style={styles.sectionCount}>{mySpots.length}</Text>
                </View>
                {loading && <PolaroidGridSkeleton />}
              </View>
            </View>
          }
          // renderItem={({ item, index }) => {
          //   const rotations = [-2, 1.5, -1];
          //   const rotate = rotations[index % 3];
          //   return (
          //     <Pressable
          //       style={({ pressed }) => [styles.gridItem, pressed && { opacity: 0.75 }]}
          //       onPress={() => router.push({ pathname: '/spot/[id]', params: { id: item.id } })}
          //     >
          //       <View style={[styles.polaroidFrame, { transform: [{ rotate: `${rotate}deg` }] }]}>
          //         {item.photo_url ? (
          //           <Image source={{ uri: item.photo_url }} style={styles.polaroidImage} />
          //         ) : (
          //           <View style={styles.gridFallback}><Ionicons name="camera-outline" size={16} color={theme.color.muted} /></View>
          //         )}
          //         {item.genre && <Text style={styles.polaroidCaption} numberOfLines={1}>{item.genre}</Text>}
          //       </View>
          //     </Pressable>
          //   );
          // }}
          renderItem={({ item, index }) => (
            <PolaroidGridItem photoUrl={item.photo_url} caption={item.title} rotate={rotationFor(index)} photoCount={item.spot_photos?.[0]?.count ?? 1} onPress={() => router.push(spotHref(item.id, item.photo_url))} />
          )}
          ListEmptyComponent={
            loading ? null : loadError ? (
              <ErrorState compact message="Couldn't load your captures. Check your connection." onRetry={loadSpots} />
            ) : (
              <EmptyState compact icon="camera-outline" message="No captures yet. Share a spot you love and it'll start your gallery." actionLabel="Add your first spot" onAction={() => router.push('/add-spot')} />
            )
          }
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={theme.color.gold} colors={[theme.color.gold]} progressBackgroundColor={theme.color.surface} />}
        />
        {/* Overlays: image viewer, tag explainer, share-profile modal, menu */}
        <ImageViewer visible={!!viewerUri} uri={viewerUri} onClose={() => setViewerUri(null)} />
        <TagInfoModal tag={infoTag} onClose={() => setInfoTag(null)} />
        {session && (
          <ShareProfileModal visible={shareVisible} onClose={() => setShareVisible(false)} userId={session.user.id} name={profile?.full_name || 'this traveler'} />
        )}
        {/* Menu. "App tour" waits 350 ms before starting, presumably so the
            sheet finishes closing before the tour overlay appears. */}
        <ActionSheet
          visible={menuVisible}
          onClose={() => setMenuVisible(false)}
          options={[
            { key: 'styles', label: 'Photo styles', icon: 'color-wand-outline', onPress: () => router.push('/photo-studio') },
            { key: 'notes', label: 'Notes', icon: 'document-text-outline', onPress: () => router.push('/notes') },
            { key: 'tour', label: 'App tour', icon: 'compass-outline', onPress: () => setTimeout(startTour, 350) },
            { key: 'settings', label: 'Settings', icon: 'settings-outline', onPress: () => router.push('/settings') },
          ]}
        />
      </ScreenBackground>
    </>
  );
}

// Styles use design tokens (colors, fonts, radii) from constants/theme.ts.
/** One number in the stats row; optionally tappable. A null value shows a dash while loading. */
function Stat({ value, label, onPress }: { value: number | null; label: string; onPress?: () => void }) {
  const body = (
    <>
      <Text style={styles.statValue}>{value ?? '–'}</Text>
      <Text style={styles.statLabel}>{label.toUpperCase()}</Text>
    </>
  );
  if (!onPress) {
    return <View style={styles.stat} accessible accessibilityLabel={`${value ?? 0} ${label}`}>{body}</View>;
  }
  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [styles.stat, pressed && styles.statPressed]}
      accessibilityRole="button"
      accessibilityLabel={`${value ?? 0} ${label}. Open`}
    >
      {body}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  stats: {
    flexDirection: 'row', alignItems: 'center', marginTop: theme.space[5], paddingVertical: theme.space[3],
    borderRadius: theme.radius.md, backgroundColor: theme.color.surface, borderWidth: 1, borderColor: theme.color.surface2,
  },
  stat: { flex: 1, alignItems: 'center', minHeight: theme.touch, justifyContent: 'center' },
  statPressed: { opacity: 0.7 },
  statValue: { fontFamily: theme.font.display, fontSize: theme.type.h2, color: theme.color.cream },
  statLabel: { fontFamily: theme.font.mono, fontSize: theme.type.micro, letterSpacing: 1, color: theme.color.muted, marginTop: 2 },
  statDivider: { width: 1, height: 28, backgroundColor: theme.color.surface2 },
  // Banner and menu button
  root: { flex: 1, },
  banner: { height: 160, backgroundColor: theme.color.surface },
  bannerScrim: { position: 'absolute', left: 0, right: 0, bottom: 0, height: 60 },
  menuIcon: { position: 'absolute', right: 16 },
  // Identity block (negative marginTop pulls the avatar up over the banner)
  header: { padding: 24, paddingTop: 0 },
  avatar: { width: 92, height: 92, borderRadius: theme.radius.pill, backgroundColor: theme.color.gold, alignItems: 'center', justifyContent: 'center', overflow: 'hidden', marginTop: -46, borderWidth: 4, borderColor: theme.color.dusk },
  avatarImage: { width: '100%', height: '100%' },
  avatarText: { fontFamily: theme.font.display, fontSize: theme.type.jumbo, color: theme.color.dusk },
  name: { fontFamily: theme.font.display, fontSize: theme.type.h1, color: theme.color.cream, marginTop: 14 },
  username: { fontFamily: theme.font.mono, fontSize: theme.type.caption, color: theme.color.gold, marginTop: 3 },
  country: { fontFamily: theme.font.bodyRegular, fontSize: theme.type.small, color: theme.color.muted, marginTop: 4 },
  bio: { fontFamily: theme.font.bodyRegular, fontSize: theme.type.small, color: theme.color.cream, marginTop: 10, lineHeight: 19 },
  // Tags and chips
  tagsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 14 },
  tag: { backgroundColor: theme.color.surface, borderWidth: 1, borderColor: theme.color.surface2, borderRadius: theme.radius.pill, paddingVertical: 5, paddingHorizontal: 12 },
  tagText: { fontFamily: theme.font.bodyRegular, fontSize: theme.type.caption, color: theme.color.muted },
  genreRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 10 },
  genreChip: { backgroundColor: theme.color.goldBadgeTint, borderRadius: theme.radius.md, paddingVertical: 4, paddingHorizontal: 10 },
  genreChipText: { fontFamily: theme.font.mono, fontSize: theme.type.micro, color: theme.color.gold },
  placeChip: { backgroundColor: theme.color.blueHourTint, borderRadius: theme.radius.md, paddingVertical: 4, paddingHorizontal: 10 },
  placeChipText: { fontFamily: theme.font.mono, fontSize: theme.type.micro, color: theme.color.blueHourLight },
  // Action buttons, Captures heading and grid
  actionsRow: { flexDirection: 'row', gap: 8, marginTop: 18 },
  actionBtn: { flex: 1, paddingHorizontal: theme.space[2] },
  divider: { height: 1, backgroundColor: theme.color.surface2, marginTop: 26, marginBottom: 16 },
  sectionEyebrow: { fontFamily: theme.font.mono, fontSize: theme.type.micro, letterSpacing: 1.5, color: theme.color.muted },
  sectionTitleRow: { flexDirection: 'row', alignItems: 'baseline', gap: 8, marginTop: 4 },
  sectionTitle: { fontFamily: theme.font.display, fontSize: theme.type.title, color: theme.color.cream },
  sectionCount: { fontFamily: theme.font.mono, fontSize: theme.type.small, color: theme.color.gold },
  gridItem: { flex: 1 / 3, aspectRatio: 0.85, padding: 4 },
  // polaroidFrame: { flex: 1, backgroundColor: theme.color.cream, borderRadius: 3, padding: 4, paddingBottom: 6, shadowColor: theme.color.shadow, shadowOpacity: 0.3, shadowRadius: 4, shadowOffset: { width: 0, height: 2 }, elevation: 3 },
  // polaroidImage: { flex: 1, borderRadius: 1 },
  // polaroidCaption: { fontFamily: theme.font.displayItalic, fontSize: 8, color: theme.color.dusk, textAlign: 'center', marginTop: 3 },
  // gridFallback: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: theme.color.surface2 },
});