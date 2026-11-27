/**
 * Route: /connect, the Connect tab: finding and managing travel connections.
 *
 * Purpose: pillar 2 of the app's thesis, meeting travelers/photographers by
 * genre or shared trip. Connections are mutual and both-sides-agreed (no
 * follower model, by design; see CLAUDE.md). Four segments:
 * - Discover: people from the `discover_people` RPC, filterable by genre.
 * - Trip: people whose trip destinations and dates overlap the user's own.
 * - Requests: incoming pending requests to accept or decline.
 * - Connections: accepted connections, removable.
 * Reachable under guard 2 in app/_layout.tsx.
 *
 * How it works:
 * - All four lists reload in parallel on every focus (useFocusEffect).
 * - Connection lifecycle is plain writes to the `connections` table: insert
 *   (request, status defaults to pending), update to 'accepted', or delete
 *   (cancel / decline / remove). Row Level Security (RLS), Postgres's
 *   per-row access rules, decides which of these writes are allowed.
 * - Connection events also create `notifications` rows via database
 *   triggers, which is how the other person hears about them.
 * - A `segment` route param (sent by the notification bell) picks the
 *   segment to open on.
 * - Deleted/anonymised accounts are filtered out of suggestion lists with
 *   excludeDeletedProfiles (lib/profiles.ts).
 */
import { useState, useCallback, useEffect, useRef } from 'react';
import { View, Text, Pressable, FlatList, StyleSheet, Alert, RefreshControl } from 'react-native';
import { Image } from 'expo-image';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useRouter, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { supabase } from '@/lib/supabase';
import { theme } from '@/constants/theme';
import { useAuth } from '@/context/AuthProvider';
import { ScreenBackground } from '@/components/ScreenBackground';
import { formatUserType } from '@/lib/formatUserType';
import { excludeDeletedProfiles } from '@/lib/profiles';
import { PersonCardSkeletonList } from '@/components/skeletons/PersonCardSkeleton';
import { Avatar } from '@/components/Avatar';
import { Button } from '@/components/Button';
import { Chip } from '@/components/Chip';
import { EmptyState, ErrorState } from '@/components/EmptyState';
import { IconButton } from '@/components/IconButton';
import { SegmentedControl } from '@/components/SegmentedControl';
import { ShareProfileModal } from '@/components/ShareProfileModal';
import { useToast } from '@/context/ToastProvider';
import { friendlyError } from '@/lib/friendlyError';
import { haptics } from '@/lib/haptics';
import { matchReasons, tripOverlap } from '@/lib/matchReasons';
import { formatDateRange, placeList } from '@/lib/tripStatus';
import { useOpenChat } from '@/hooks/useConnection';
import { spotHref } from '@/lib/spotLinks';

// Segment tabs, in display order. `as const` makes each name a literal type,
// so `Segment` below is the union 'Discover' | 'Trip' | 'Requests' | 'Connections'.
const SEGMENTS = ['Discover', 'Trip', 'Requests', 'Connections'] as const;
type Segment = typeof SEGMENTS[number];
// Genre chips shown above the Discover list (an "All" chip is added in front).
const GENRE_FILTERS = ['Street', 'Landscape', 'Portrait', 'Astro', 'Wildlife', 'Architecture', 'Travel'];

/**
 * A suggested person in Discover or Trip, plus the viewer's connection state
 * with them. Discover rows come from the discover_people RPC; Trip rows are
 * built client-side in loadTripMatches with the same shape.
 * connection_status: 'none' | 'pending' | 'accepted'. is_requester: true when
 * the viewer sent the pending request.
 */
type Person = {
  id: string; username: string | null; full_name: string | null; avatar_url: string | null;
  user_type: string | null; photography_genres: string[] | null; home_city: string | null;
  connection_status: string; is_requester: boolean; connection_id: string | null;
  latest_photo_url: string | null; latest_spot_id: string | null;
  // Present on Trip rows (read straight from profiles); discover_people may not return them.
  place_interests?: string[] | null;
  trip_destinations?: string[] | null; trip_start_date?: string | null; trip_end_date?: string | null;
};
/** A profile embedded in a connections query (null if the join found nothing). */
type PersonRef = {
  id: string; username: string | null; full_name: string | null; avatar_url: string | null;
  trip_destinations?: string[] | null; trip_start_date?: string | null; trip_end_date?: string | null;
} | null;
/**
 * One row of the `connections` table with the requester's (and, for the
 * Connections list, the recipient's) profile joined in.
 */
type ConnectionRow = { id: string; requester_id: string; recipient_id: string; requester: PersonRef; recipient?: PersonRef };

/** Display name for a person: username, else full name, else 'traveler'. */
function handleOf(p: { username?: string | null; full_name?: string | null }) {
  return p.username || p.full_name || 'traveler';
}

/** Connect tab screen component (default export = the route). */
export default function ConnectScreen() {
  const router = useRouter();
  const { session, profile } = useAuth();
  const insets = useSafeAreaInsets();
  const toast = useToast();
  const { openChat, opening } = useOpenChat();
  const { segment: paramSegment } = useLocalSearchParams<{ segment?: string }>();
  const [segment, setSegment] = useState<Segment>('Discover');

  // The notification bell deep-links here with a `segment` param (e.g. tapping
  // a "connect_accepted" notification should land on Connections, not whatever
  // segment happened to be active) — this tab stays mounted between visits, so
  // a plain useState initializer alone wouldn't pick up a later navigation.
  useEffect(() => {
    if (paramSegment && (SEGMENTS as readonly string[]).includes(paramSegment)) {
      setSegment(paramSegment as Segment);
    }
  }, [paramSegment]);
  // One list per segment, the active Discover genre chip (null = All), and
  // the first-load flag that shows skeletons.
  const [people, setPeople] = useState<Person[]>([]);
  const [tripMatches, setTripMatches] = useState<Person[]>([]);
  const [requests, setRequests] = useState<ConnectionRow[]>([]);
  const [connections, setConnections] = useState<ConnectionRow[]>([]);
  const [genreFilter, setGenreFilter] = useState<string | null>(null);
  // Mirror of genreFilter for the focus reload, whose useCallback does not
  // list genreFilter as a dependency. Reading the state there would see the
  // value from when the callback was created and reload Discover unfiltered
  // while the chip still showed the chosen genre. The ref is always current.
  const genreRef = useRef<string | null>(null);
  const [loading, setLoading] = useState(true);
  // True once the first load finished: later reloads skip the skeletons.
  const hasLoadedRef = useRef(false);
  const [refreshing, setRefreshing] = useState(false);
  // The Discover RPC failed: show an error state with Retry instead of "no one here".
  const [discoverError, setDiscoverError] = useState(false);
  // Id of the person / request whose button is waiting on the network (spinner).
  const [busyId, setBusyId] = useState<string | null>(null);
  const [shareVisible, setShareVisible] = useState(false);

  /**
   * Discover list: calls the discover_people RPC (optionally filtered by
   * genre), which already includes each person's connection status and
   * latest spot photo, then drops deleted accounts. On error the list shows
   * an error state with Retry.
   */
  async function loadDiscover(genre: string | null) {
    const { data, error } = await supabase.rpc('discover_people', { search_genre: genre });
    if (error || !data) { setDiscoverError(true); return; }
    setDiscoverError(false);
    setPeople(await excludeDeletedProfiles(data as Person[]));
  }
  /**
   * Trip list: people whose planned trip shares at least one destination
   * with the viewer's and whose dates overlap. Empty when the viewer's own
   * profile has no complete trip (destinations + start + end date).
   */
  async function loadTripMatches() {
    // Guard: without a full trip on the viewer's profile there is nothing to match.
    if (!session || !profile?.trip_destinations?.length || !profile.trip_start_date || !profile.trip_end_date) {
      setTripMatches([]);
      return;
    }
    // A plain profiles select rather than extending discover_people — that
    // RPC's SQL isn't in this repo (applied live against Supabase, not
    // tracked in migrations), so its exact candidate-pool scoping is
    // unknown. This is lower-risk and doesn't depend on guessing it.
    // `overlaps` is an exact array-element match (destinations are stored
    // trimmed + lowercased on save) — not fuzzy, e.g. "paris" won't match
    // "paris, france"; real spelling/format consistency is a planned
    // follow-up (place autocomplete), not solved here.
    // Date overlap: two ranges overlap when each starts on or before the
    // other ends, hence their start <= my end AND their end >= my start.
    // The viewer and deleted accounts are excluded.
    const { data } = await supabase
      .from('profiles')
      .select('id, username, full_name, avatar_url, user_type, photography_genres, home_city, place_interests, trip_destinations, trip_start_date, trip_end_date')
      .overlaps('trip_destinations', profile.trip_destinations)
      .lte('trip_start_date', profile.trip_end_date)
      .gte('trip_end_date', profile.trip_start_date)
      .neq('id', session.user.id)
      .is('deleted_at', null);
    if (!data) { setTripMatches([]); return; }

    // Shape returned by the get_connection_status RPC.
    type ConnRow = { id: string; status: string; is_requester: boolean };
    // A plain profiles select has no connection info, so look up the
    // viewer's status with each match (one RPC per match, run in parallel)
    // and fill the Person fields that Discover rows get from their RPC.
    // Trip rows have no latest photo, so the thumbnail is not shown for them.
    const withStatus = await Promise.all(
      data.map(async (row): Promise<Person> => {
        const { data: connData } = await supabase.rpc('get_connection_status', { other_id: row.id }).maybeSingle() as { data: ConnRow | null };
        return {
          ...row,
          latest_photo_url: null,
          latest_spot_id: null,
          connection_status: connData?.status ?? 'none',
          is_requester: connData?.is_requester ?? false,
          connection_id: connData?.id ?? null,
        };
      })
    );
    setTripMatches(withStatus);
  }
  /**
   * Requests list: pending connections sent TO the viewer. The
   * `requester:requester_id(...)` select syntax is a PostgREST embedded join
   * that pulls in the requester's profile through the foreign key.
   */
  async function loadRequests() {
    if (!session) return;
    const { data } = await supabase
      .from('connections')
      .select('id, requester_id, recipient_id, requester:requester_id(id, username, full_name, avatar_url)')
      .eq('recipient_id', session.user.id)
      .eq('status', 'pending');
    setRequests((data as any) ?? []);
  }
  /**
   * Connections list: accepted connections where the viewer is either side
   * (the `.or(...)` filter), with both profiles joined so the render can
   * show whichever person is not the viewer.
   */
  async function loadConnections() {
    if (!session) return;
    const { data } = await supabase
      .from('connections')
      .select('id, requester_id, recipient_id, requester:requester_id(id, username, full_name, avatar_url, trip_destinations, trip_start_date, trip_end_date), recipient:recipient_id(id, username, full_name, avatar_url, trip_destinations, trip_start_date, trip_end_date)')
      .or(`requester_id.eq.${session.user.id},recipient_id.eq.${session.user.id}`)
      .eq('status', 'accepted');
    setConnections((data as any) ?? []);
  }

  /**
   * Reloads all four lists in parallel. Skeletons show only on the first
   * load; later focus visits and pull-to-refresh update the lists in place,
   * so returning to the tab doesn't flash placeholder cards over real ones.
   */
  const loadAll = useCallback(async () => {
    if (!hasLoadedRef.current) setLoading(true);
    await Promise.all([loadDiscover(genreRef.current), loadTripMatches(), loadRequests(), loadConnections()]);
    hasLoadedRef.current = true;
    setLoading(false);
  // The loaders read session/profile at call time; these deps are what they depend on.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session, profile?.trip_destinations, profile?.trip_start_date, profile?.trip_end_date]);

  // Reload whenever the tab gains focus: the tab stays mounted between
  // visits, so useEffect alone would show stale data.
  useFocusEffect(useCallback(() => { loadAll(); }, [loadAll]));

  async function onRefresh() {
    setRefreshing(true);
    await loadAll();
    setRefreshing(false);
  }

  /**
   * Sends a connection request by inserting a `connections` row. After the
   * insert succeeds, the person is patched to 'pending' (with the new row
   * id, needed for cancel) in both the Discover and Trip lists, since the
   * same person can appear in both.
   */
  async function sendRequest(person: Person) {
    if (!session) return;
    setBusyId(person.id);
    const { data, error } = await supabase.from('connections').insert({ requester_id: session.user.id, recipient_id: person.id }).select('id').single();
    setBusyId(null);
    if (error || !data) {
      toast.error(friendlyError(error, "Couldn't send the request. Try again."));
      return;
    }
    const patch = (p: Person) => (p.id === person.id ? { ...p, connection_status: 'pending', is_requester: true, connection_id: data.id } : p);
    setPeople((prev) => prev.map(patch));
    setTripMatches((prev) => prev.map(patch));
    toast.success(`Request sent to ${handleOf(person)}.`);
  }
  /**
   * Withdraws a request the viewer sent: optimistically resets the person
   * to 'none' in both lists, then deletes the row. If the delete fails, both
   * lists are reloaded from the server so the button shows the real status.
   */
  async function cancelRequest(connectionId: string, personId: string) {
    haptics.toggle();
    const patch = (p: Person) => (p.id === personId ? { ...p, connection_status: 'none', connection_id: null } : p);
    setPeople((prev) => prev.map(patch));
    setTripMatches((prev) => prev.map(patch));
    const { error } = await supabase.from('connections').delete().eq('id', connectionId);
    if (error) {
      toast.error(friendlyError(error, "Couldn't cancel the request. Try again."));
      loadDiscover(genreRef.current); loadTripMatches();
    }
  }
  /**
   * Accept (status -> 'accepted') or decline (delete the row) an incoming
   * request, then refetch every list, since the person's status shows in all
   * of them. The refetches are fired without awaiting. They run even when the
   * write fails, so the lists always show what the server actually holds.
   */
  async function respondToRequest(row: ConnectionRow, accept: boolean) {
    setBusyId(row.id);
    const { error } = accept
      ? await supabase.from('connections').update({ status: 'accepted' }).eq('id', row.id)
      : await supabase.from('connections').delete().eq('id', row.id);
    setBusyId(null);
    if (error) toast.error(friendlyError(error, accept ? "Couldn't accept the request. Try again." : "Couldn't decline the request. Try again."));
    else if (accept) toast.success(`You're connected with ${handleOf(row.requester || {})}.`);
    loadRequests(); loadConnections(); loadDiscover(genreRef.current); loadTripMatches();
  }
  /** Confirms, then deletes an accepted connection and refetches the affected lists. */
  function removeConnection(id: string, name: string) {
    Alert.alert(`Remove ${name}?`, "You'll need to send a new request to connect again.", [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Remove', style: 'destructive', onPress: async () => {
        haptics.warning();
        const { error } = await supabase.from('connections').delete().eq('id', id);
        if (error) toast.error(friendlyError(error, "Couldn't remove the connection. Try again."));
        loadConnections(); loadDiscover(genreRef.current); loadTripMatches();
      } },
    ]);
  }
  /** Genre chip tap: store the choice and reload Discover with it (null = All). */
  function applyGenreFilter(g: string | null) { genreRef.current = g; setGenreFilter(g); loadDiscover(g); }

  const openProfile = (id: string) => router.push({ pathname: '/user/[id]', params: { id } });

  // Shared by Discover and Trip — same row shape, same connection actions.
  /**
   * Renders one person card: avatar, name, "type · genre" line, home city,
   * an optional latest-spot thumbnail (framed with viewfinder corners), and
   * the action button that matches the connection state.
   */
  function renderPersonCard(item: Person) {
    const typeLabel = formatUserType(item.user_type);
    const name = handleOf(item);
    // Action button by state:
    //   none                    -> Connect (send request)
    //   pending, viewer sent it -> Cancel request
    //   pending, they sent it   -> Respond (jumps to the Requests segment)
    //   accepted                -> static "Connected" label
    return (
      <View style={styles.personCard}>
        <View style={styles.cardTopRow}>
          <Pressable
            style={({ pressed }) => [styles.personInfo, pressed && styles.pressed]}
            onPress={() => openProfile(item.id)}
            accessibilityRole="button"
            accessibilityLabel={`${name}${typeLabel ? `, ${typeLabel}` : ''}${item.home_city ? `, from ${item.home_city}` : ''}. Open profile`}
          >
            <Avatar uri={item.avatar_url} label={name} size={42} ring />
            <View style={styles.flex}>
              <Text style={styles.personName} numberOfLines={1}>{name}</Text>
              {!!(typeLabel || item.photography_genres?.[0]) && (
                <Text style={styles.personMeta} numberOfLines={1}>{[typeLabel, item.photography_genres?.[0]].filter(Boolean).join(' · ')}</Text>
              )}
              {item.home_city && (
                <View style={styles.cityRow}>
                  <Ionicons name="location-outline" size={12} color={theme.color.muted} />
                  <Text style={styles.personCity} numberOfLines={1}>{item.home_city}</Text>
                </View>
              )}
            </View>
          </Pressable>
          {item.latest_photo_url && item.latest_spot_id ? (
            <Pressable
              style={({ pressed }) => [styles.thumbWrap, pressed && styles.pressed]}
              onPress={() => router.push(spotHref(item.latest_spot_id!, item.latest_photo_url))}
              accessibilityRole="imagebutton"
              accessibilityLabel={`${name}'s latest spot`}
            >
              <Image source={{ uri: item.latest_photo_url }} style={styles.thumb} contentFit="cover" recyclingKey={item.latest_photo_url} />
              <View style={styles.thumbCornerTL} /><View style={styles.thumbCornerBR} />
            </Pressable>
          ) : null}
        </View>

        {/* Why this person: overlapping trip, shared genres, same city. */}
        {(() => {
          const reasons = matchReasons(profile, item, 2);
          return reasons.length > 0 ? (
            <View style={styles.reasons}>
              {reasons.map((r) => (
                <View key={r.kind} style={styles.reason}>
                  <Ionicons name={r.kind === 'trip' ? 'airplane-outline' : r.kind === 'city' ? 'home-outline' : 'sparkles-outline'} size={12} color={theme.color.gold} />
                  <Text style={styles.reasonText} numberOfLines={1}>{r.text}</Text>
                </View>
              ))}
            </View>
          ) : null;
        })()}

        {item.connection_status === 'none' && (
          <Button label="Connect" icon="person-add-outline" size="sm" style={styles.cardAction} loading={busyId === item.id} onPress={() => sendRequest(item)} accessibilityLabel={`Connect with ${name}`} />
        )}
        {item.connection_status === 'pending' && item.is_requester && (
          <Button label="Request sent · Cancel" variant="ghost" size="sm" style={styles.cardAction} haptic={false} onPress={() => item.connection_id && cancelRequest(item.connection_id, item.id)} accessibilityLabel={`Cancel your request to ${name}`} />
        )}
        {item.connection_status === 'pending' && !item.is_requester && (
          <Button label="Respond to request" variant="secondary" size="sm" style={styles.cardAction} onPress={() => setSegment('Requests')} />
        )}
        {item.connection_status === 'accepted' && (
          <View style={styles.connectedPill} accessibilityLabel={`Connected with ${name}`}>
            <Ionicons name="checkmark" size={14} color={theme.color.gold} />
            <Text style={styles.connectedText}>Connected</Text>
          </View>
        )}
      </View>
    );
  }

  // Whether the viewer has a complete trip; picks the Trip empty-state message.
  const hasTrip = !!(profile?.trip_destinations?.length && profile?.trip_start_date && profile?.trip_end_date);

  const refresh = (
    <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={theme.color.gold} colors={[theme.color.gold]} progressBackgroundColor={theme.color.surface} />
  );
  const listStyle = styles.list;

  return (
    <ScreenBackground>
      {/* Header: title and the segmented control. Requests shows a count badge. */}
      <View style={[styles.header, { paddingTop: insets.top + theme.space[4] }]}>
        <Text style={styles.title} accessibilityRole="header">Connect</Text>
        <SegmentedControl
          segments={SEGMENTS.map((s) => ({ key: s, label: s, badge: s === 'Requests' ? requests.length : 0 }))}
          value={segment}
          onChange={setSegment}
        />
      </View>

      {/* Body: skeletons on first load, otherwise one FlatList per segment
          (Discover, Trip, Requests, Connections, in that order below). */}
      {loading ? (
        <View style={styles.skeletonWrap}><PersonCardSkeletonList /></View>
      ) : segment === 'Discover' ? (
        <FlatList
          data={discoverError ? [] : people}
          keyExtractor={(item) => item.id}
          contentContainerStyle={listStyle}
          refreshControl={refresh}
          ListHeaderComponent={
            <FlatList
              horizontal showsHorizontalScrollIndicator={false} data={['All', ...GENRE_FILTERS]} keyExtractor={(i) => i}
              contentContainerStyle={styles.chipRow}
              renderItem={({ item }) => (
                <Chip label={item} selected={genreFilter === item || (item === 'All' && !genreFilter)} onPress={() => applyGenreFilter(item === 'All' ? null : item)} />
              )}
            />
          }
          renderItem={({ item }) => renderPersonCard(item)}
          ListEmptyComponent={
            discoverError ? (
              <ErrorState message="Couldn't load people to discover. Check your connection." onRetry={() => loadDiscover(genreRef.current)} />
            ) : genreFilter ? (
              <EmptyState icon="people-outline" message={`No ${genreFilter.toLowerCase()} photographers here yet.`} actionLabel="Show everyone" onAction={() => applyGenreFilter(null)} />
            ) : (
              <EmptyState icon="people-outline" message="No one else here yet. Share your profile to invite the travelers you shoot with." actionLabel="Share my profile" onAction={() => setShareVisible(true)} />
            )
          }
        />
      ) : segment === 'Trip' ? (
        <FlatList
          data={tripMatches}
          keyExtractor={(item) => item.id}
          contentContainerStyle={listStyle}
          refreshControl={refresh}
          renderItem={({ item }) => renderPersonCard(item)}
          ListEmptyComponent={
            hasTrip ? (
              <EmptyState icon="airplane-outline" message="No one's heading your way on those dates yet. Check back closer to your trip." />
            ) : (
              <EmptyState icon="airplane-outline" message="Add where and when you're traveling to find people going to the same place." actionLabel="Add my trip" onAction={() => router.push('/edit-profile')} />
            )
          }
        />
      ) : segment === 'Requests' ? (
        <FlatList
          data={requests}
          keyExtractor={(item) => item.id}
          contentContainerStyle={listStyle}
          refreshControl={refresh}
          renderItem={({ item }) => {
            const name = handleOf(item.requester || {});
            return (
              <View style={styles.personCard}>
                <Pressable
                  style={({ pressed }) => [styles.personInfo, pressed && styles.pressed]}
                  onPress={() => item.requester && openProfile(item.requester.id)}
                  accessibilityRole="button"
                  accessibilityLabel={`${name} wants to connect. Open profile`}
                >
                  <Avatar uri={item.requester?.avatar_url} label={name} size={42} ring />
                  <View style={styles.flex}>
                    <Text style={styles.personName} numberOfLines={1}>{name}</Text>
                    <Text style={styles.personCity}>wants to connect</Text>
                  </View>
                </Pressable>
                <View style={styles.respondRow}>
                  <Button label="Accept" size="sm" haptic="success" style={styles.flex} loading={busyId === item.id} onPress={() => respondToRequest(item, true)} accessibilityLabel={`Accept ${name}'s request`} />
                  <Button label="Decline" variant="ghost" size="sm" style={styles.flex} disabled={busyId === item.id} onPress={() => respondToRequest(item, false)} accessibilityLabel={`Decline ${name}'s request`} />
                </View>
              </View>
            );
          }}
          ListEmptyComponent={<EmptyState icon="mail-open-outline" message="No pending requests. When someone wants to travel or shoot with you, it'll show up here." actionLabel="Discover people" onAction={() => setSegment('Discover')} />}
        />
      ) : (
        <FlatList
          data={connections}
          keyExtractor={(item) => item.id}
          contentContainerStyle={listStyle}
          refreshControl={refresh}
          renderItem={({ item }) => {
            // Show the person on the other side of the connection, whichever
            // side the viewer is on. Skip the row if that profile is missing.
            const other = item.requester_id === session?.user.id ? item.recipient : item.requester;
            if (!other) return null;
            const name = handleOf(other);
            // Both traveling to the same place at the same time? Say so.
            const overlap = profile ? tripOverlap(profile, other) : null;
            return (
              <View style={styles.personCard}>
                <View style={styles.cardTopRow}>
                  <Pressable
                    style={({ pressed }) => [styles.personInfo, pressed && styles.pressed]}
                    onPress={() => openProfile(other.id)}
                    accessibilityRole="button"
                    accessibilityLabel={`${name}. Open profile`}
                  >
                    <Avatar uri={other.avatar_url} label={name} size={42} ring />
                    <View style={styles.flex}>
                      <Text style={styles.personName} numberOfLines={1}>{name}</Text>
                      {overlap && (
                        <View style={styles.cityRow}>
                          <Ionicons name="airplane-outline" size={12} color={theme.color.gold} />
                          <Text style={styles.overlapText} numberOfLines={1}>Also in {placeList(overlap.places)} · {formatDateRange(overlap.start, overlap.end)}</Text>
                        </View>
                      )}
                    </View>
                  </Pressable>
                  <IconButton icon="chatbubble-outline" variant="outline" iconSize={18} disabled={opening} onPress={() => openChat(other.id)} accessibilityLabel={`Message ${name}`} />
                  <IconButton icon="person-remove-outline" variant="outline" color={theme.color.ember} iconSize={18} onPress={() => removeConnection(item.id, name)} accessibilityLabel={`Remove ${name} from your connections`} />
                </View>
              </View>
            );
          }}
          ListEmptyComponent={<EmptyState icon="people-circle-outline" message="No connections yet. Find people who shoot what you shoot." actionLabel="Discover people" onAction={() => setSegment('Discover')} />}
        />
      )}
      {session && (
        <ShareProfileModal visible={shareVisible} onClose={() => setShareVisible(false)} userId={session.user.id} name={profile?.full_name || 'this traveler'} />
      )}
    </ScreenBackground>
  );
}

// Styles use design tokens (colors, fonts, radii, spacing) from constants/theme.ts.
const styles = StyleSheet.create({
  flex: { flex: 1 },
  pressed: { opacity: 0.75 },
  // Header
  header: { paddingHorizontal: theme.space[6], paddingBottom: theme.space[2] },
  title: { fontFamily: theme.font.display, fontSize: theme.type.h1, color: theme.color.cream, marginBottom: theme.space[4] },
  skeletonWrap: { padding: theme.space[5] },
  list: { padding: theme.space[5], paddingBottom: 110, flexGrow: 1 },
  chipRow: { gap: theme.space[2], paddingBottom: theme.space[4] },
  // Person card, avatar and latest-spot thumbnail with viewfinder corners
  personCard: { backgroundColor: theme.color.surface, borderWidth: 1, borderColor: theme.color.surface2, borderRadius: theme.radius.md, padding: theme.space[3], marginBottom: theme.space[3] },
  cardTopRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: theme.space[2] },
  personInfo: { flexDirection: 'row', alignItems: 'center', gap: theme.space[3], flex: 1, minHeight: theme.touch },
  personName: { fontFamily: theme.font.body, fontSize: theme.type.body, color: theme.color.cream },
  personMeta: { fontFamily: theme.font.mono, fontSize: theme.type.micro, color: theme.color.gold, marginTop: 3 },
  cityRow: { flexDirection: 'row', alignItems: 'center', gap: 3, marginTop: 2 },
  personCity: { fontFamily: theme.font.bodyRegular, fontSize: theme.type.caption, color: theme.color.muted },
  thumbWrap: { width: 50, height: 50, marginLeft: theme.space[2] },
  thumb: { width: '100%', height: '100%', borderRadius: theme.radius.tile },
  thumbCornerTL: { position: 'absolute', top: -2, left: -2, width: 10, height: 10, borderTopWidth: 1.5, borderLeftWidth: 1.5, borderColor: theme.color.gold },
  thumbCornerBR: { position: 'absolute', bottom: -2, right: -2, width: 10, height: 10, borderBottomWidth: 1.5, borderRightWidth: 1.5, borderColor: theme.color.gold },
  // Connection actions
  cardAction: { marginTop: theme.space[3] },
  connectedPill: { marginTop: theme.space[3], minHeight: theme.touch, flexDirection: 'row', gap: 5, borderWidth: 1, borderColor: theme.color.gold, borderRadius: theme.radius.pill, alignItems: 'center', justifyContent: 'center' },
  connectedText: { fontFamily: theme.font.body, fontSize: theme.type.small, color: theme.color.gold },
  reasons: { flexDirection: 'row', flexWrap: 'wrap', gap: theme.space[2], marginTop: theme.space[3] },
  reason: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: theme.space[3], paddingVertical: 5, borderRadius: theme.radius.pill, backgroundColor: theme.color.goldBadgeTint, maxWidth: '100%' },
  reasonText: { flexShrink: 1, fontFamily: theme.font.body, fontSize: theme.type.caption, color: theme.color.gold },
  overlapText: { flexShrink: 1, fontFamily: theme.font.body, fontSize: theme.type.caption, color: theme.color.gold },
  respondRow: { flexDirection: 'row', gap: theme.space[2], marginTop: theme.space[3] },
});
