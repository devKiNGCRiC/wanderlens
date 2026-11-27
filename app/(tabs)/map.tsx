/**
 * Route: /map, the Map tab: the crowdsourced photo-spot map.
 *
 * Purpose: shows community spots in the visible map area as photo pins on a
 * MapLibre map (pillar 1 of the app's thesis: real photographers' spots).
 * Tapping a pin opens a card docked at the bottom with the photo (a group of
 * posts swipes sideways), genre and timing details, and "Open spot". Genre
 * chips filter the pins, a locate-me button recenters on the user, and two
 * floating buttons open the AI trail generator and the shared Capture sheet
 * (same button as the Feed). Deleting a spot lives only on Spot detail, next
 * to Edit, not on this quick preview. Reachable under guard 2 in
 * app/_layout.tsx.
 *
 * How it works:
 * - Spots are loaded for the area on screen: every time the user finishes
 *   panning or zooming, `nearby_spots` is called around the visible centre,
 *   with a radius that covers the visible area (5-300 km). Before this the
 *   map only ever loaded 30 km around the user's GPS position, so a spot
 *   posted via "Search a place" for another trip never appeared.
 * - On focus: gets the device location, starts at the focus point or the
 *   user, and re-loads the last viewed area so a newly added spot shows up.
 * - Spots a few metres apart are grouped by clusterSpots (lib/clusterSpots.ts)
 *   into one pin with a count badge; the card then pages through that group.
 * - Pins are React views drawn with MapLibre's ViewAnnotation.
 * - Optional `focusLat` / `focusLng` route params (spot detail's "View on
 *   map") centre the camera on a specific point at zoom 14. On first mount
 *   that is the Camera's initialViewState; when the tab is already mounted
 *   the camera flies there.
 * - The genre filter is applied on the client to the spots already loaded
 *   for the visible area, then clustered; tapping the map closes the card.
 *
 * Why MapLibre + OpenFreeMap: react-native-maps needs a Google Maps API key
 * and billing account even for non-Google tiles; OpenFreeMap tiles are free
 * (see CLAUDE.md, Stack).
 *
 * Gotchas: ViewAnnotation has a known async-image snapshot-timing quirk
 * (CLAUDE.md, deferred ShapeSource/SymbolLayer rewrite). The `deselectNonce`
 * key trick below is how a pin is made tappable again after closing the card.
 */
import { useState, useCallback, useMemo, useRef, useEffect } from 'react';
import { View, StyleSheet, Text, Pressable, ActivityIndicator, Image, Linking, ScrollView, FlatList, type NativeSyntheticEvent } from 'react-native';
import { Map, Camera, UserLocation, ViewAnnotation, type CameraRef, type ViewStateChangeEvent } from '@maplibre/maplibre-react-native';
import Animated, { SlideInDown, SlideOutDown } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useFocusEffect, useRouter, useLocalSearchParams } from 'expo-router';
import { supabase } from '@/lib/supabase';
import { theme } from '@/constants/theme';
import { Ionicons } from '@expo/vector-icons';
import { ImageViewer } from '@/components/ImageViewer';
import { useUserLocation } from '@/hooks/useUserLocation';
import { useTourTarget } from '@/hooks/useTourTarget';
import { clusterSpots, haversineMeters } from '@/lib/clusterSpots';
import { ScreenBackground } from '@/components/ScreenBackground';
import { EmptyState } from '@/components/EmptyState';
import { IconButton } from '@/components/IconButton';
import { useToast } from '@/context/ToastProvider';
import { Button } from '@/components/Button';
import { CaptureButton } from '@/components/CaptureButton';
import { Chip } from '@/components/Chip';
import { haptics } from '@/lib/haptics';

// Free vector map style from OpenFreeMap ("liberty" theme); no API key needed.
import { OPENFREEMAP_STYLE } from '@/constants/map';
import { spotHref } from '@/lib/spotLinks';

// Bounds for the spot query radius. The minimum keeps a zoomed-in view from
// asking for a tiny circle; the maximum caps how much a zoomed-out view
// downloads over mobile data.
const MIN_RADIUS_KM = 5;
const MAX_RADIUS_KM = 300;

/** An area to load spots for: a centre point and a radius in km. */
type Region = { lat: number; lng: number; radiusKm: number };

/** One row from the nearby_spots RPC, including coordinates for the pin. */
type Spot = {
  id: string; title: string; genre: string | null; lng: number; lat: number;
  description: string | null; best_time: string | null; photo_url: string | null;
  time_of_day: string | null; created_by: string | null; location_label: string | null;
};

/** Map tab screen component (default export = the route). */
export default function MapScreen() {
  const router = useRouter();
  // Optional deep-link params to centre the map on a given point. Route
  // params always arrive as strings, so they are converted with Number() below.
  const params = useLocalSearchParams<{ focusLat?: string; focusLng?: string }>();
  const insets = useSafeAreaInsets();
  const { refresh, permissionDenied } = useUserLocation();
  const toast = useToast();
  // Ref the first-run tour uses to spotlight the AI trail FAB.
  const trailFabRef = useTourTarget('map-trail-fab');
  // coords: the user's position (null = unknown or permission denied).
  // spots: nearby spots from the RPC.
  // selectedCluster / focusedIndex: which pin's group is open in the card,
  // and which spot of that group is shown.
  // deselectNonce: bumped on close to remount the pins (see closeCard).
  // viewerVisible: full-screen photo viewer open or closed.
  const [coords, setCoords] = useState<{ lat: number; lng: number } | null>(null);
  const [spots, setSpots] = useState<Spot[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedCluster, setSelectedCluster] = useState<Spot[] | null>(null);
  const [focusedIndex, setFocusedIndex] = useState(0);
  const [deselectNonce, setDeselectNonce] = useState(0);
  const [viewerVisible, setViewerVisible] = useState(false);
  // Lets code move the camera (used for "View on map" when the tab is
  // already mounted, where initialViewState no longer applies).
  const cameraRef = useRef<CameraRef>(null);
  // The last area spots were loaded for, so returning to the tab re-loads
  // what the user was looking at rather than jumping back to their GPS area.
  const lastRegionRef = useRef<Region | null>(null);
  // Increments per request so a slow, older response can't overwrite the
  // spots of the area the user has since moved to.
  const requestIdRef = useRef(0);
  // Genre chip filter (null = all). Applied on the client to the loaded spots.
  const [genre, setGenre] = useState<string | null>(null);
  // The spot card's photo pager: its measured width and a ref for jumping to a post.
  const [pagerWidth, setPagerWidth] = useState(0);
  const pagerRef = useRef<FlatList<Spot>>(null);

  // Group nearby spots into pins. useMemo re-runs the clustering only when
  // `spots` changes, not on every render (e.g. when paging the card).
  const visibleSpots = useMemo(
    () => (genre ? spots.filter((s) => s.genre?.toLowerCase() === genre.toLowerCase()) : spots),
    [spots, genre],
  );
  const clusters = useMemo(() => clusterSpots(visibleSpots), [visibleSpots]);

  /**
   * Loads the spots for one area through the nearby_spots RPC and remembers
   * the area. Responses from superseded requests are dropped.
   */
  const loadRegion = useCallback(async (region: Region) => {
    lastRegionRef.current = region;
    const requestId = ++requestIdRef.current;
    const { data, error } = await supabase.rpc('nearby_spots', { lat: region.lat, long: region.lng, radius_km: region.radiusKm });
    if (requestId !== requestIdRef.current) return;
    if (!error && data) setSpots(data as Spot[]);
  }, []);

  /**
   * Fires when the user stops panning/zooming (and after the first render).
   * The query radius is the distance from the visible centre to a corner of
   * the screen, so the circle covers everything on screen, clamped to
   * MIN/MAX_RADIUS_KM.
   */
  function handleRegionDidChange(e: NativeSyntheticEvent<ViewStateChangeEvent>) {
    const { center, bounds } = e.nativeEvent;
    if (!center || !bounds) return;
    const [lng, lat] = center;
    const [west, , , north] = bounds;
    const cornerKm = haversineMeters(lat, lng, north, west) / 1000;
    const radiusKm = Math.min(MAX_RADIUS_KM, Math.max(MIN_RADIUS_KM, Math.ceil(cornerKm)));
    loadRegion({ lat, lng, radiusKm });
  }

  // Every time the tab gains focus (useFocusEffect is expo-router's "run when
  // this screen is focused" hook): refresh the user's location, then re-load
  // the last viewed area, so a spot added via the + FAB appears after
  // returning. On the very first visit there is no last area yet, so load
  // around the focus point (if any) or the user.
  const init = useCallback(async () => {
    const loc = await refresh();
    // No location (permission denied or no fix): stop loading; the render
    // below then shows the permission state because coords is still null.
    if (!loc) { setLoading(false); return; }
    setCoords(loc);
    await loadRegion(lastRegionRef.current ?? { lat: loc.lat, lng: loc.lng, radiusKm: 30 });
    setLoading(false);
  }, [refresh, loadRegion]);

  useFocusEffect(useCallback(() => { init(); }, [init]));

  /** Genre chip tap: filter the pins and close any open card (it may now be hidden). */
  function pickGenre(next: string | null) {
    setGenre(next);
    if (selectedCluster) closeCard();
  }

  /** Locate-me: get a fresh fix and fly the camera back to the user. */
  async function recenter() {
    haptics.tap();
    const loc = await refresh();
    if (!loc) { toast.error("Couldn't get your location. Check that location is on."); return; }
    setCoords(loc);
    cameraRef.current?.flyTo({ center: [loc.lng, loc.lat], zoom: 13 });
  }

  /** "Try again" on the no-location state: spinner, then ask for a fix again. */
  function retryLocation() {
    setLoading(true);
    init();
  }

  // "View on map" from a spot: when focus params arrive while the map is
  // already mounted, fly the camera there. The move triggers
  // handleRegionDidChange, which loads that area's spots.
  const focusLat = params.focusLat ? Number(params.focusLat) : null;
  const focusLng = params.focusLng ? Number(params.focusLng) : null;
  useEffect(() => {
    if (focusLat === null || focusLng === null) return;
    cameraRef.current?.flyTo({ center: [focusLng, focusLat], zoom: 14 });
  }, [focusLat, focusLng]);

  /**
   * Closes the spot card and resets paging. Bumping `deselectNonce` changes
   * every pin's key, which remounts the ViewAnnotations and clears MapLibre's
   * internal "selected" state, so tapping the same pin again fires onSelect.
   */
  function closeCard() {
    setSelectedCluster(null);
    setFocusedIndex(0);
    setDeselectNonce((n) => n + 1);
  }

  // Loading and no-permission states replace the whole map.
  if (loading) {
    return <ScreenBackground><View style={styles.center}><ActivityIndicator color={theme.color.gold} /></View></ScreenBackground>;
  }
  if (!coords) {
    // Once denied, the OS won't ask again, so the button goes to Settings.
    return (
      <ScreenBackground>
        <View style={styles.center}>
          <EmptyState
            icon="map-outline"
            title="The map needs your location"
            message={permissionDenied
              ? 'Location access is off for Wanderlens. Turn it on in Settings to see spots around you.'
              : "We couldn't get a fix on where you are. Check that location is on, then try again."}
            actionLabel={permissionDenied ? 'Open Settings' : 'Try again'}
            onAction={() => (permissionDenied ? Linking.openSettings() : retryLocation())}
          />
        </View>
      </ScreenBackground>
    );
  }

  // Initial camera centre. MapLibre takes coordinates as [longitude,
  // latitude], the reverse of the usual lat/lng order.
  const focusCenter: [number, number] = params.focusLat && params.focusLng
    ? [Number(params.focusLng), Number(params.focusLat)]
    : [coords.lng, coords.lat];
  // The single spot currently shown in the card, or null when no pin is open.
  const selected = selectedCluster ? selectedCluster[focusedIndex] : null;
  const filteredOut = genre !== null && spots.length > 0 && visibleSpots.length === 0;

  return (
    <ScreenBackground>
    <View style={styles.container}>
      <Map style={styles.map} mapStyle={OPENFREEMAP_STYLE} logo={false} onRegionDidChange={handleRegionDidChange} onPress={() => { if (selectedCluster) closeCard(); }}>
        {/* initialViewState only applies when the camera first mounts; later
            moves go through cameraRef (see the focus-params effect). */}
        <Camera ref={cameraRef} initialViewState={{ center: focusCenter, zoom: params.focusLat ? 14 : 12 }} />
        {/* The "you are here" dot. */}
        <UserLocation animated accuracy />
        {/* One pin per cluster. The first spot in the group supplies the
            position and thumbnail; a badge shows the group size if > 1. */}
        {clusters.map((cluster) => {
          const primary = cluster[0];
          return (
            <ViewAnnotation
              key={`${primary.id}-${deselectNonce}`}
              id={`${primary.id}-${deselectNonce}`}
              lngLat={[primary.lng, primary.lat]}
              onSelect={() => { haptics.tap(); setSelectedCluster(cluster); setFocusedIndex(0); }}
            >
              <View style={styles.pin}>
                {primary.photo_url ? (
                  <Image source={{ uri: primary.photo_url }} style={styles.pinImage} />
                ) : (
                  <View style={styles.pinFallback}><Ionicons name="camera" size={16} color={theme.color.gold} /></View>
                )}
                {cluster.length > 1 && (
                  <View style={styles.pinBadge}><Text style={styles.pinBadgeText}>{cluster.length}</Text></View>
                )}
              </View>
            </ViewAnnotation>
          );
        })}
      </Map>

      {/* Top overlay: genre chips over the map, and the locate-me button under them. */}
      <View style={[styles.topOverlay, { top: insets.top + theme.space[2] }]} pointerEvents="box-none">
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipRow}>
          {MAP_GENRES.map((g) => (
            <Chip
              key={g}
              label={g}
              selected={g === 'All' ? genre === null : genre === g}
              onPress={() => pickGenre(g === 'All' ? null : g)}
              accessibilityLabel={g === 'All' ? 'Show all spots' : `Show only ${g} spots`}
            />
          ))}
        </ScrollView>
        <View style={styles.overlayRow} pointerEvents="box-none">
          {filteredOut ? (
            <View style={styles.filterNote}>
              <Text style={styles.filterNoteText}>No {genre?.toLowerCase()} spots in this area. Zoom out or pick another genre.</Text>
            </View>
          ) : <View />}
          <IconButton icon="locate" variant="surface" iconSize={20} onPress={recenter} accessibilityLabel="Center the map on my location" style={styles.locateBtn} />
        </View>
      </View>

      {/* Spot card for the tapped pin, docked at the bottom. A cluster's
          photos swipe sideways; the thumbnails below jump to a post. */}
      {selected && selectedCluster && (
        <Animated.View entering={SlideInDown.duration(240)} exiting={SlideOutDown.duration(180)} style={styles.card}>
          <View style={styles.cardHeader}>
            <Text style={styles.clusterCounter}>
              {selectedCluster.length > 1 ? `${focusedIndex + 1} OF ${selectedCluster.length} POSTS HERE` : 'SPOT'}
            </Text>
            <IconButton icon="close" variant="plain" size={32} iconSize={18} color={theme.color.muted} onPress={closeCard} accessibilityLabel="Close spot preview" />
          </View>

          <View style={styles.pager} onLayout={(e) => setPagerWidth(e.nativeEvent.layout.width)}>
            {pagerWidth > 0 && (
              <FlatList
                ref={pagerRef}
                data={selectedCluster}
                keyExtractor={(s) => s.id}
                horizontal
                pagingEnabled
                showsHorizontalScrollIndicator={false}
                getItemLayout={(_, i) => ({ length: pagerWidth, offset: pagerWidth * i, index: i })}
                onMomentumScrollEnd={(e) => setFocusedIndex(Math.round(e.nativeEvent.contentOffset.x / pagerWidth))}
                renderItem={({ item }) => (
                  <Pressable
                    onPress={() => setViewerVisible(true)}
                    disabled={!item.photo_url}
                    accessibilityRole="imagebutton"
                    accessibilityLabel={`${item.title}. View full screen`}
                  >
                    {item.photo_url
                      ? <Image source={{ uri: item.photo_url }} style={[styles.cardImage, { width: pagerWidth }]} />
                      : <View style={[styles.cardImage, styles.cardImageFallback, { width: pagerWidth }]}><Ionicons name="camera-outline" size={22} color={theme.color.muted} /></View>}
                  </Pressable>
                )}
              />
            )}
          </View>

          {selectedCluster.length > 1 && (
            <View style={styles.clusterStrip}>
              {selectedCluster.map((s, i) => (
                <Pressable
                  key={s.id}
                  onPress={() => { setFocusedIndex(i); pagerRef.current?.scrollToIndex({ index: i, animated: true }); }}
                  hitSlop={2}
                  style={[styles.clusterThumbWrap, i === focusedIndex && styles.clusterThumbActive]}
                  accessibilityRole="button"
                  accessibilityState={{ selected: i === focusedIndex }}
                  accessibilityLabel={`${s.title}, post ${i + 1} of ${selectedCluster.length}`}
                >
                  {s.photo_url ? <Image source={{ uri: s.photo_url }} style={styles.clusterThumb} /> : <View style={[styles.clusterThumb, styles.cardImageFallback]} />}
                </Pressable>
              ))}
            </View>
          )}

          {/* Spot details */}
          <Text style={styles.cardTitle} numberOfLines={2}>{selected.title}</Text>
          {selected.location_label && (
            <View style={styles.cardLocationRow}>
              <Ionicons name="location-outline" size={13} color={theme.color.muted} />
              <Text style={styles.cardLocation} numberOfLines={1}>{selected.location_label}</Text>
            </View>
          )}
          {!!(selected.genre || selected.time_of_day || selected.best_time) && (
            <Text style={styles.cardMeta} numberOfLines={1}>
              {[selected.genre, selected.time_of_day, selected.best_time].filter(Boolean).join(' · ')}
            </Text>
          )}
          {selected.description && <Text style={styles.cardDescription} numberOfLines={2}>{selected.description}</Text>}

          <Button
            label="Open spot"
            icon="arrow-forward"
            variant="secondary"
            size="sm"
            haptic={false}
            style={styles.cardButton}
            onPress={() => router.push(spotHref(selected.id, selected.photo_url))}
            accessibilityLabel={`Open ${selected.title}`}
          />
        </Animated.View>
      )}

      {/* Full-screen viewer for the card photo */}
      <ImageViewer visible={viewerVisible} uri={selected?.photo_url} onClose={() => setViewerVisible(false)} />

      {/* Floating buttons, hidden while a spot card is open so they never
          sit on top of it: AI trail (sparkles) above, Capture below — the
          same Capture button, in the same corner, as on the Feed. */}
      {!selected && (
        <>
          <IconButton
            ref={trailFabRef}
            collapsable={false}
            icon="sparkles"
            variant="surface"
            size={46}
            iconSize={20}
            onPress={() => router.push('/trail-generator')}
            accessibilityLabel="Generate an AI photo trail"
            style={styles.trailFab}
          />
          <CaptureButton style={styles.fab} />
        </>
      )}
    </View>
    </ScreenBackground>
  );
}

// Genre chips over the map; 'All' clears the filter.
const MAP_GENRES = ['All', 'Street', 'Landscape', 'Portrait', 'Astro', 'Wildlife', 'Architecture', 'Travel'];

// Styles use design tokens (colors, fonts, radii, spacing) from constants/theme.ts.
const styles = StyleSheet.create({
  // Layout and loading / permission fallback
  container: { flex: 1 },
  map: { flex: 1 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: theme.space[6] },
  // Map pins and the cluster count badge
  pin: { width: 44, height: 44, borderRadius: theme.radius.pill, borderWidth: 3, borderColor: theme.color.gold, overflow: 'visible', backgroundColor: theme.color.surface, shadowColor: theme.color.shadow, shadowOpacity: 0.4, shadowRadius: 6, shadowOffset: { width: 0, height: 3 }, elevation: 5 },
  pinImage: { width: '100%', height: '100%', borderRadius: theme.radius.pill },
  pinFallback: { width: '100%', height: '100%', borderRadius: theme.radius.pill, alignItems: 'center', justifyContent: 'center' },
  pinBadge: { position: 'absolute', top: -4, right: -4, minWidth: 18, height: 18, borderRadius: theme.radius.pill, backgroundColor: theme.color.ember, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 4, borderWidth: 1.5, borderColor: theme.color.dusk },
  pinBadgeText: { fontFamily: theme.font.body, fontSize: theme.type.micro, lineHeight: 13, color: theme.color.cream },
  // Top overlay: chips, filter note and locate-me
  topOverlay: { position: 'absolute', left: 0, right: 0 },
  chipRow: { gap: theme.space[2], paddingHorizontal: theme.space[4], paddingVertical: theme.space[1] },
  overlayRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', paddingHorizontal: theme.space[4], marginTop: theme.space[2], gap: theme.space[2] },
  filterNote: { flex: 1, backgroundColor: theme.color.photoScrim, borderRadius: theme.radius.md, paddingHorizontal: theme.space[3], paddingVertical: theme.space[2] },
  filterNoteText: { fontFamily: theme.font.bodyRegular, fontSize: theme.type.caption, color: theme.color.cream },
  locateBtn: { shadowColor: theme.color.shadow, shadowOpacity: 0.3, shadowRadius: 6, shadowOffset: { width: 0, height: 3 }, elevation: 5 },
  // Spot card, docked at the bottom
  card: {
    position: 'absolute', left: theme.space[3], right: theme.space[3], bottom: theme.space[3],
    backgroundColor: theme.color.surface, borderRadius: theme.radius.lg, padding: theme.space[4], paddingTop: theme.space[2],
    borderWidth: 1, borderColor: theme.color.surface2,
    shadowColor: theme.color.shadow, shadowOpacity: 0.4, shadowRadius: 16, shadowOffset: { width: 0, height: 8 }, elevation: 10,
  },
  cardHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: theme.space[1] },
  clusterCounter: { fontFamily: theme.font.mono, fontSize: theme.type.micro, letterSpacing: 1, color: theme.color.gold },
  pager: { height: 150, borderRadius: theme.radius.md, overflow: 'hidden', backgroundColor: theme.color.surface2 },
  cardImage: { height: 150 },
  cardImageFallback: { alignItems: 'center', justifyContent: 'center', backgroundColor: theme.color.surface2 },
  clusterStrip: { flexDirection: 'row', flexWrap: 'wrap', gap: theme.space[2], marginTop: theme.space[3] },
  clusterThumbWrap: { width: 40, height: 40, borderRadius: theme.radius.tile, overflow: 'hidden', opacity: 0.8, borderWidth: 2, borderColor: theme.color.surface2 },
  clusterThumbActive: { opacity: 1, borderColor: theme.color.gold },
  clusterThumb: { width: '100%', height: '100%' },
  cardTitle: { fontFamily: theme.font.display, fontSize: theme.type.title, color: theme.color.cream, marginTop: theme.space[3] },
  cardLocationRow: { flexDirection: 'row', alignItems: 'center', gap: 3, marginTop: 3 },
  cardLocation: { flex: 1, fontFamily: theme.font.bodyRegular, fontSize: theme.type.caption, color: theme.color.muted },
  cardMeta: { fontFamily: theme.font.mono, fontSize: theme.type.micro, color: theme.color.gold, marginTop: theme.space[1] },
  cardDescription: { fontFamily: theme.font.bodyRegular, fontSize: theme.type.small, color: theme.color.cream, marginTop: theme.space[2], lineHeight: 18 },
  cardButton: { marginTop: theme.space[3] },
  // Floating buttons: same corner and size as the Feed's Capture button
  trailFab: { position: 'absolute', right: 23, bottom: 88 },
  fab: { position: 'absolute', right: 20, bottom: 24 },
});
