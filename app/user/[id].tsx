/**
 * Route: /user/[id], another user's public profile.
 *
 * Purpose: what you see when you tap someone else's name or avatar anywhere
 * in the app (feed, Connect tab, spot comments, group members, chat). Shows
 * their banner, avatar, bio, tags and genres, the mutual-connection button
 * set, a Message button, and a polaroid grid of the spots they've posted.
 * This is the "connection layer" pillar of Wanderlens: connections are
 * mutual and both-sides-agreed, so there is no follower count here by design
 * (see CLAUDE.md). This route is
 * registered by name in the signed-in-and-onboarded <Stack.Protected> block of app/_layout.tsx.
 *
 * How it works:
 * - If the id is your own, load() redirects to your own Profile tab instead.
 * - Reads the profile and their spots from the profiles and spots tables,
 *   the connection state from the get_connection_status RPC, and whether you
 *   blocked them from blocked_users.
 * - Connection lifecycle writes go to the connections table: insert
 *   (request), update status to 'accepted' (accept), delete (cancel,
 *   decline, or remove).
 * - "Message" calls get_or_create_direct_conversation and opens /chat/[id].
 * - The "..." menu offers Block/Unblock and Report (report_content RPC).
 *
 * Why:
 * - useFocusEffect re-fetches whenever the screen regains focus, so the
 *   connection state is current after coming back from a chat or another
 *   profile.
 */
import { useState, useCallback } from 'react';
import { View, Text, Pressable, StyleSheet, FlatList, ActivityIndicator, Alert } from 'react-native';
import { Image } from 'expo-image';
import { useLocalSearchParams, useRouter, useFocusEffect, Stack } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { supabase } from '@/lib/supabase';
import { theme } from '@/constants/theme';
import { useAuth } from '@/context/AuthProvider';
import { ImageViewer } from '@/components/ImageViewer';
import { ActionSheet } from '@/components/ActionSheet';
import { ScreenBackground } from '@/components/ScreenBackground';
import { PolaroidGridItem, rotationFor } from '@/components/PolaroidGridItem';
import { flagEmoji, COUNTRIES } from '@/constants/countries';
import { formatUserType } from '@/lib/formatUserType';
import { TripStatusLine } from '@/components/TripStatusLine';
import { spotHref } from '@/lib/spotLinks';
import { useToast } from '@/context/ToastProvider';

/** A user's public profile row from the profiles table. */
type PublicProfile = {
  id: string; full_name: string | null; username: string | null; bio: string | null;
  avatar_url: string | null; banner_url: string | null; user_type: string | null;
  travel_style: string | null; home_city: string | null; country: string | null;
  photography_genres: string[] | null; place_interests: string[] | null;
  trip_destinations: string[] | null; trip_start_date: string | null; trip_end_date: string | null;
};
/** One of the user's spots, just enough to render a polaroid grid tile. */
// spot_photos is PostgREST's embedded count: one `{ count }` element (0 for spots posted before multi-photo).
type Spot = { id: string; title: string; photo_url: string | null; genre: string | null; spot_photos: { count: number }[] };
/**
 * The connection between the viewer and this user.
 * status 'none' = no row; 'pending' = request waiting; 'accepted' = connected.
 * isRequester is true when the viewer sent the request (decides Cancel vs. Accept/Decline).
 */
type ConnState = { id: string | null; status: 'none' | 'pending' | 'accepted'; isRequester: boolean };

/**
 * Public profile screen component. Loads the profile on focus and renders
 * the header, connection/message actions and the captures grid.
 */
export default function PublicProfile() {
  const toast = useToast();
  // `id` is the profile owner's user id from the URL.
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { session } = useAuth();
  // Profile data, their spots and the connection state between viewer and profile owner.
  const [profile, setProfile] = useState<PublicProfile | null>(null);
  const [spots, setSpots] = useState<Spot[]>([]);
  const [conn, setConn] = useState<ConnState>({ id: null, status: 'none', isRequester: false });
  // UI state: loading, full-screen avatar viewer, message button spinner, block status and the two action sheets.
  const [loading, setLoading] = useState(true);
  // True when the profile itself could not be loaded (offline, or no such user).
  const [loadError, setLoadError] = useState(false);
  const [viewerUri, setViewerUri] = useState<string | null>(null);
  const [messaging, setMessaging] = useState(false);
  const [myBlocked, setMyBlocked] = useState(false);
  const [menuVisible, setMenuVisible] = useState(false);
  const [reportSheetVisible, setReportSheetVisible] = useState(false);

  /**
   * Fetches the profile, their spots, and (when signed in) the connection and
   * block state. Runs on focus.
   */
  const load = useCallback(async () => {
    if (!id) return;
    // Viewing your own id: send the user to the Profile tab, which has the editable version.
    if (session && id === session.user.id) {
      router.replace('/(tabs)/profile');
      return;
    }
    const { data: profileData, error: profileError } = await supabase.from('profiles').select('*').eq('id', id).maybeSingle();
    // Without this check a failed or empty lookup left the spinner up forever.
    if (profileError || !profileData) {
      setLoadError(true);
      setLoading(false);
      return;
    }
    setLoadError(false);
    setProfile(profileData as PublicProfile);
    const { data: spotsData } = await supabase.from('spots').select('id, title, photo_url, genre, spot_photos(count)').eq('created_by', id).order('created_at', { ascending: false });
    setSpots((spotsData as Spot[]) ?? []);

    // Relationship data depends on who is viewing, so only fetch it with a session.
    if (session) {
      // Shape of the row the get_connection_status RPC returns; no row means not connected.
      type ConnRow = { id: string; status: string; is_requester: boolean };
      const { data: connData } = await supabase.rpc('get_connection_status', { other_id: id }).maybeSingle() as { data: ConnRow | null };
      if (connData) setConn({ id: connData.id, status: connData.status as any, isRequester: connData.is_requester });
      else setConn({ id: null, status: 'none', isRequester: false });

      // Did the viewer block this person? Used to disable the Message button and label the menu.
      const { data: blockRow } = await supabase.from('blocked_users').select('id').eq('blocker_id', session.user.id).eq('blocked_id', id).maybeSingle();
      setMyBlocked(!!blockRow);
    }
    setLoading(false);
  }, [id, session]);

  // Re-load whenever this screen gains focus (expo-router's focus-aware effect).
  useFocusEffect(useCallback(() => { load(); }, [load]));

  /** Sends a connection request (new pending row with the viewer as requester). */
  async function sendRequest() {
    if (!session || !id) return;
    const { data } = await supabase.from('connections').insert({ requester_id: session.user.id, recipient_id: id }).select('id').single();
    if (data) setConn({ id: data.id, status: 'pending', isRequester: true });
  }
  /** Withdraws the viewer's own pending request by deleting the row. */
  async function cancelRequest() {
    if (!conn.id) return;
    const { error } = await supabase.from('connections').delete().eq('id', conn.id);
    if (error) { showActionError(); return; }
    setConn({ id: null, status: 'none', isRequester: false });
  }
  /**
   * Responds to an incoming request: accept flips the row to 'accepted',
   * decline deletes it. The button only changes once the write succeeds.
   */
  async function respond(accept: boolean) {
    if (!conn.id) return;
    const { error } = accept
      ? await supabase.from('connections').update({ status: 'accepted' }).eq('id', conn.id)
      : await supabase.from('connections').delete().eq('id', conn.id);
    if (error) { showActionError(); return; }
    if (accept) setConn((c) => ({ ...c, status: 'accepted' }));
    else setConn({ id: null, status: 'none', isRequester: false });
  }
  /** Removes an accepted connection by deleting the row. */
  async function removeConnection() {
    if (!conn.id) return;
    const { error } = await supabase.from('connections').delete().eq('id', conn.id);
    if (error) { showActionError(); return; }
    setConn({ id: null, status: 'none', isRequester: false });
  }
  /** Shared alert for a connection/block action that the server rejected. */
  function showActionError() {
    toast.error("That didn't go through. Check your connection and try again.");
  }
  /**
   * Opens a one-to-one chat with this user. The RPC returns the existing direct
   * conversation if there is one, otherwise creates it, then we navigate to it.
   * The `messaging` flag ignores repeat taps while the request is in flight.
   */
  async function messageUser() {
    if (!session || !id || messaging) return;
    setMessaging(true);
    const { data, error } = await supabase.rpc('get_or_create_direct_conversation', { other_user_id: id });
    setMessaging(false);
    if (!error && data) router.push({ pathname: '/chat/[id]', params: { id: data as string } });
  }
  /**
   * Blocks or unblocks this user via blocked_users. Unblocking happens
   * immediately; blocking asks for confirmation first.
   */
  function toggleBlock() {
    if (!session || !id) return;
    if (myBlocked) {
      supabase.from('blocked_users').delete().eq('blocker_id', session.user.id).eq('blocked_id', id)
        .then(({ error }) => { if (error) showActionError(); else setMyBlocked(false); });
      return;
    }
    Alert.alert(`Block ${profile?.username || profile?.full_name || 'this person'}?`, "They won't be able to message you.", [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Block', style: 'destructive', onPress: async () => {
        const { error } = await supabase.from('blocked_users').insert({ blocker_id: session.user.id, blocked_id: id });
        if (error) showActionError(); else setMyBlocked(true);
      } },
    ]);
  }
  /** Files a report about this user via the report_content RPC; thanks the viewer only if it went through. */
  async function submitReport(reason: string) {
    if (!id) return;
    const { error } = await supabase.rpc('report_content', { p_target_type: 'user', p_target_id: id, p_reason: reason });
    if (error) toast.error("Couldn't send the report. Check your connection and try again.");
    else toast.success("Thanks. We'll review this.");
  }
  /** Opens the "..." menu (Block / Report). */
  function openMenu() {
    setMenuVisible(true);
  }

  // Error state: the profile could not be loaded. Offers Retry and a way back.
  if (loadError) {
    return (
      <ScreenBackground>
        <Stack.Screen options={{ headerShown: false }} />
        <View style={styles.errorWrap}>
          <Text style={styles.errorText}>Couldn&apos;t load this profile. The account may no longer exist, or you might be offline.</Text>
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

  // Loading state: gold spinner while the profile loads.
  if (loading || !profile) {
    return (
      <>
        <Stack.Screen options={{ headerShown: false }} />
        <View style={styles.center}><ActivityIndicator color={theme.color.gold} /></View>
      </>
    );
  }

  // Derived display values: avatar initial, readable user-type label, and the ISO country code for the flag emoji.
  const initial = profile.full_name?.charAt(0)?.toUpperCase() || '?';
  const typeLabel = formatUserType(profile.user_type);
  const countryCode = COUNTRIES.find((c) => c.name === profile.country)?.code;

  // Loaded state: a 3-column grid of the user's spots. The whole profile
  // header is the list's ListHeaderComponent so everything scrolls together.
  return (
    <ScreenBackground>
      <Stack.Screen options={{ headerShown: false }} />
      <FlatList
        data={spots}
        keyExtractor={(item) => item.id}
        numColumns={3}
        contentContainerStyle={{ paddingBottom: 60 }}
        ListHeaderComponent={
          <View>
            {/* Banner image (or warm gradient) with back and "..." menu buttons. */}
            <View style={styles.banner}>
              {profile.banner_url ? <Image source={{ uri: profile.banner_url }} style={StyleSheet.absoluteFill} /> : <LinearGradient colors={theme.gradient.sunsetBannerFade} style={StyleSheet.absoluteFill} />}
              <Pressable hitSlop={4} accessibilityRole="button" accessibilityLabel="Back" onPress={() => router.back()} style={[styles.backBtn, { top: insets.top + 10 }]}>
                <Ionicons name="chevron-back" size={20} color={theme.color.cream} />
              </Pressable>
              <Pressable hitSlop={4} accessibilityRole="button" accessibilityLabel="More: block or report" onPress={openMenu} style={[styles.menuBtn, { top: insets.top + 10 }]}>
                <Ionicons name="ellipsis-horizontal" size={20} color={theme.color.cream} />
              </Pressable>
            </View>
            {/* Profile header: avatar (tap to enlarge), name, handle, country, bio. */}
            <View style={styles.header}>
              <Pressable onPress={() => profile.avatar_url && setViewerUri(profile.avatar_url)} style={styles.avatarRing}>
                <View style={styles.avatar}>
                  {profile.avatar_url ? <Image source={{ uri: profile.avatar_url }} style={styles.avatarImage} /> : <Text style={styles.avatarText}>{initial}</Text>}
                </View>
              </Pressable>
              <Text style={styles.name}>{profile.full_name || 'Traveler'}</Text>
              {profile.username ? <Text style={styles.username}>@{profile.username}</Text> : null}
              {profile.country && <Text style={styles.country}>{countryCode ? flagEmoji(countryCode) : ''} {profile.country}</Text>}
              {profile.bio ? <Text style={styles.bio}>{profile.bio}</Text> : null}
              {/* Where they're heading, are now, or last went: useful when deciding to connect. */}
              <TripStatusLine destinations={profile.trip_destinations} startDate={profile.trip_start_date} endDate={profile.trip_end_date} />
              {/* Tag chips: user type, travel style, home city. */}
              <View style={styles.tagsRow}>
                {typeLabel && <View style={styles.tag}><Text style={styles.tagText}>{typeLabel}</Text></View>}
                {profile.travel_style && <View style={styles.tag}><Text style={styles.tagText}>{profile.travel_style}</Text></View>}
                {profile.home_city && <View style={styles.tag}><Text style={styles.tagText}>📍 {profile.home_city}</Text></View>}
              </View>
              {/* Photography genres (gold chips) and place interests (purple chips). */}
              {!!profile.photography_genres?.length && (
                <View style={styles.genreRow}>
                  {profile.photography_genres.map((g) => <View key={g} style={styles.genreChip}><Text style={styles.genreChipText}>{g}</Text></View>)}
                </View>
              )}
              {!!profile.place_interests?.length && (
                <View style={styles.genreRow}>
                  {profile.place_interests.map((p) => <View key={p} style={styles.placeChip}><Text style={styles.placeChipText}>{p}</Text></View>)}
                </View>
              )}

              {/* Connection actions: exactly one of these four blocks shows, based on conn.status and who sent the request. */}
              {conn.status === 'none' && (
                <Pressable onPress={sendRequest} style={styles.connectBtn}><Ionicons name="person-add-outline" size={15} color={theme.color.dusk} /><Text style={styles.connectBtnText}>Connect</Text></Pressable>
              )}
              {conn.status === 'pending' && conn.isRequester && (
                <Pressable onPress={cancelRequest} style={styles.pendingBtn}><Text style={styles.pendingBtnText}>Cancel request</Text></Pressable>
              )}
              {conn.status === 'pending' && !conn.isRequester && (
                <View style={styles.respondRow}>
                  <Pressable onPress={() => respond(true)} style={[styles.connectBtn, { flex: 1 }]}><Text style={styles.connectBtnText}>Accept</Text></Pressable>
                  <Pressable onPress={() => respond(false)} style={[styles.pendingBtn, { flex: 1 }]}><Text style={styles.pendingBtnText}>Decline</Text></Pressable>
                </View>
              )}
              {conn.status === 'accepted' && (
                <View style={styles.respondRow}>
                  <View style={[styles.connectedBtn, { flex: 1 }]}><Ionicons name="checkmark" size={14} color={theme.color.gold} /><Text style={styles.connectedBtnText}>Connected</Text></View>
                  <Pressable accessibilityRole="button" accessibilityLabel="Remove connection" onPress={removeConnection} style={styles.removeBtn}><Ionicons name="person-remove-outline" size={18} color={theme.color.ember} /></Pressable>
                </View>
              )}

              {/* Message button: spinner while opening the chat, disabled if the viewer blocked this person. */}
              <Pressable onPress={messageUser} disabled={messaging || myBlocked} style={[styles.messageBtn, myBlocked && styles.messageBtnDisabled]}>
                {messaging ? (
                  <ActivityIndicator size="small" color={theme.color.gold} />
                ) : myBlocked ? (
                  <Text style={styles.messageBtnText}>You blocked this person</Text>
                ) : (
                  <>
                    <Ionicons name="chatbubble-outline" size={15} color={theme.color.gold} />
                    <Text style={styles.messageBtnText}>Message</Text>
                  </>
                )}
              </Pressable>

              {/* Divider and "Captures" heading above the spot grid. */}
              <View style={styles.divider} />
              <Text style={styles.sectionTitle}>Captures ({spots.length})</Text>
            </View>
          </View>
        }
        renderItem={({ item, index }) => (
          <PolaroidGridItem photoUrl={item.photo_url} caption={item.title} rotate={rotationFor(index)} photoCount={item.spot_photos?.[0]?.count ?? 1} onPress={() => router.push(spotHref(item.id, item.photo_url))} />
        )}
      />
      {/* Full-screen avatar viewer. */}
      <ImageViewer visible={!!viewerUri} uri={viewerUri} onClose={() => setViewerUri(null)} />

      {/* "..." menu: Block/Unblock and Report. */}
      <ActionSheet
        visible={menuVisible}
        onClose={() => setMenuVisible(false)}
        title={profile.username || profile.full_name || 'traveler'}
        options={[
          { key: 'block', label: myBlocked ? 'Unblock' : 'Block', icon: myBlocked ? 'lock-open-outline' : 'lock-closed-outline', destructive: !myBlocked, onPress: toggleBlock },
          { key: 'report', label: 'Report', icon: 'flag-outline', destructive: true, onPress: () => setReportSheetVisible(true) },
        ]}
      />

      {/* Report reasons sheet; each option submits a report_content call. */}
      <ActionSheet
        visible={reportSheetVisible}
        onClose={() => setReportSheetVisible(false)}
        title="Report this person?"
        options={[
          { key: 'spam', label: 'Spam', onPress: () => submitReport('spam') },
          { key: 'harassment', label: 'Harassment', onPress: () => submitReport('harassment') },
          { key: 'inappropriate', label: 'Inappropriate content', onPress: () => submitReport('inappropriate_content') },
          { key: 'other', label: 'Other', onPress: () => submitReport('other') },
        ]}
      />
    </ScreenBackground>
  );
}

// Styles use design tokens (colors, fonts, radii) from constants/theme.ts.
const styles = StyleSheet.create({
  // Loading, banner and floating buttons
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: theme.color.dusk },
  // Load-error state (matches the Retry pattern in app/(tabs)/chat.tsx)
  errorWrap: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  errorText: { fontFamily: theme.font.bodyRegular, fontSize: theme.type.small, color: theme.color.muted, textAlign: 'center', paddingHorizontal: 40 },
  retryBtn: { marginTop: 16, borderWidth: 1, borderColor: theme.color.surface2, borderRadius: theme.radius.md, paddingVertical: 12, paddingHorizontal: 24 },
  retryText: { fontFamily: theme.font.body, fontSize: theme.type.small, color: theme.color.gold },
  errorBackBtn: { marginTop: 8, paddingVertical: 12, paddingHorizontal: 24 },
  errorBackText: { fontFamily: theme.font.body, fontSize: theme.type.small, color: theme.color.muted },
  banner: { height: 140, backgroundColor: theme.color.surface },
  backBtn: { position: 'absolute', left: 16, width: 36, height: 36, borderRadius: theme.radius.pill, backgroundColor: theme.color.scrim, alignItems: 'center', justifyContent: 'center' },
  menuBtn: { position: 'absolute', right: 16, width: 36, height: 36, borderRadius: theme.radius.pill, backgroundColor: theme.color.scrim, alignItems: 'center', justifyContent: 'center' },
  // Header: avatar, name, bio
  header: { padding: 24, paddingTop: 0 },
  avatarRing: { width: 96, height: 96, borderRadius: theme.radius.pill, borderWidth: 3, borderColor: theme.color.gold, alignItems: 'center', justifyContent: 'center', marginTop: -48, backgroundColor: theme.color.dusk },
  avatar: { width: 84, height: 84, borderRadius: theme.radius.pill, backgroundColor: theme.color.gold, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  avatarImage: { width: '100%', height: '100%' },
  avatarText: { fontFamily: theme.font.display, fontSize: theme.type.display, color: theme.color.dusk },
  name: { fontFamily: theme.font.display, fontSize: theme.type.h2, color: theme.color.cream, marginTop: 14 },
  username: { fontFamily: theme.font.mono, fontSize: theme.type.caption, color: theme.color.gold, marginTop: 2 },
  country: { fontFamily: theme.font.bodyRegular, fontSize: theme.type.small, color: theme.color.muted, marginTop: 4 },
  bio: { fontFamily: theme.font.bodyRegular, fontSize: theme.type.small, color: theme.color.cream, marginTop: 10, lineHeight: 19 },
  // Tag and genre chips
  tagsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 14 },
  tag: { backgroundColor: theme.color.surface, borderWidth: 1, borderColor: theme.color.surface2, borderRadius: theme.radius.pill, paddingVertical: 5, paddingHorizontal: 12 },
  tagText: { fontFamily: theme.font.bodyRegular, fontSize: theme.type.caption, color: theme.color.muted },
  genreRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 10 },
  genreChip: { backgroundColor: theme.color.goldBadgeTint, borderRadius: theme.radius.md, paddingVertical: 4, paddingHorizontal: 10 },
  genreChipText: { fontFamily: theme.font.mono, fontSize: theme.type.micro, color: theme.color.gold },
  placeChip: { backgroundColor: theme.color.blueHourTint, borderRadius: theme.radius.md, paddingVertical: 4, paddingHorizontal: 10 },
  placeChipText: { fontFamily: theme.font.mono, fontSize: theme.type.micro, color: theme.color.blueHourLight },
  // Connection and message buttons
  connectBtn: { flexDirection: 'row', gap: 7, marginTop: 18, backgroundColor: theme.color.gold, borderRadius: theme.radius.md, paddingVertical: 12, alignItems: 'center', justifyContent: 'center' },
  connectBtnText: { fontFamily: theme.font.body, fontSize: theme.type.small, color: theme.color.dusk },
  pendingBtn: { marginTop: 18, borderWidth: 1, borderColor: theme.color.surface2, borderRadius: theme.radius.md, paddingVertical: 12, alignItems: 'center' },
  pendingBtnText: { fontFamily: theme.font.bodyRegular, fontSize: theme.type.small, color: theme.color.muted },
  connectedBtn: { flexDirection: 'row', gap: 6, borderWidth: 1, borderColor: theme.color.gold, borderRadius: theme.radius.md, paddingVertical: 12, alignItems: 'center', justifyContent: 'center' },
  connectedBtnText: { fontFamily: theme.font.bodyRegular, fontSize: theme.type.small, color: theme.color.gold },
  removeBtn: { width: 44, borderWidth: 1, borderColor: theme.color.surface2, borderRadius: theme.radius.md, alignItems: 'center', justifyContent: 'center' },
  messageBtn: { flexDirection: 'row', gap: 7, marginTop: 10, borderWidth: 1, borderColor: theme.color.gold, borderRadius: theme.radius.md, paddingVertical: 12, alignItems: 'center', justifyContent: 'center' },
  messageBtnDisabled: { borderColor: theme.color.surface2 },
  messageBtnText: { fontFamily: theme.font.body, fontSize: theme.type.small, color: theme.color.gold },
  respondRow: { flexDirection: 'row', gap: 10, marginTop: 18 },
  // Divider and section title
  divider: { height: 1, backgroundColor: theme.color.surface2, marginTop: 24, marginBottom: 14 },
  sectionTitle: { fontFamily: theme.font.display, fontSize: theme.type.title, color: theme.color.cream },
});