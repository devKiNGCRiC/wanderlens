/**
 * Route: /chat, the Chat tab: the conversation list.
 *
 * Purpose: lists the user's direct and group conversations in two segments:
 * Inbox (accepted conversations) and Requests (message requests from people
 * the user hasn't accepted yet). Tapping a row opens /chat/[id]; long-pressing
 * an Inbox row opens options (pin, mute, favourite, archive, mark unread,
 * clear, delete). Header buttons open archived chats and a compose menu
 * (new message / new group). Reachable under guard 2 in app/_layout.tsx.
 *
 * How it works:
 * - On every focus, calls the `list_conversations` RPC twice in parallel,
 *   once per status ('accepted' and 'request'), then re-syncs the Chat tab
 *   badge through ChatProvider.refreshUnreadCount.
 * - Accepting a request updates the user's own `conversation_members` row;
 *   declining and every per-conversation option go through RPCs
 *   (`decline_conversation_request`, `set_conversation_flag`, etc.), so the
 *   change applies only to the viewer's side of the conversation.
 * - Has explicit loading (skeleton), error (message + Retry) and empty states.
 */
import { useState, useCallback, useRef } from 'react';
import { View, Text, FlatList, StyleSheet, Alert, RefreshControl } from 'react-native';
import { useRouter, useFocusEffect } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { supabase } from '@/lib/supabase';
import { theme } from '@/constants/theme';
import { useAuth } from '@/context/AuthProvider';
import { useChat } from '@/context/ChatProvider';
import { useToast } from '@/context/ToastProvider';
import { ScreenBackground } from '@/components/ScreenBackground';
import { ActionSheet } from '@/components/ActionSheet';
import { Button } from '@/components/Button';
import { EmptyState, ErrorState } from '@/components/EmptyState';
import { IconButton } from '@/components/IconButton';
import { SegmentedControl } from '@/components/SegmentedControl';
import { ConversationRow, type ConversationSummary } from '@/components/chat/ConversationRow';
import { flagDeletedConversationPeers } from '@/lib/profiles';
import { friendlyError } from '@/lib/friendlyError';
import { haptics } from '@/lib/haptics';
import { ConversationOptionsSheet, type ConversationAction } from '@/components/chat/ConversationOptionsSheet';
import { ConversationRowSkeletonList } from '@/components/skeletons/ConversationRowSkeleton';

// Segment tabs; `Segment` is the union type 'Inbox' | 'Requests'.
const SEGMENTS = ['Inbox', 'Requests'] as const;
type Segment = typeof SEGMENTS[number];

/** Chat tab screen component (default export = the route). */
export default function ChatListScreen() {
  const router = useRouter();
  const { session } = useAuth();
  const { refreshUnreadCount } = useChat();
  const insets = useSafeAreaInsets();
  const toast = useToast();
  // Active segment, the two conversation lists, load/error flags, the
  // conversation whose options sheet is open (null = closed), and the
  // compose menu's visibility.
  const [segment, setSegment] = useState<Segment>('Inbox');
  const [conversations, setConversations] = useState<ConversationSummary[]>([]);
  const [requests, setRequests] = useState<ConversationSummary[]>([]);
  const [loading, setLoading] = useState(true);
  // True once the first load finished: later reloads (focus, after an
  // action, pull-to-refresh) update the list in place instead of flashing
  // the skeleton over it.
  const hasLoadedRef = useRef(false);
  const [refreshing, setRefreshing] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const [optionsFor, setOptionsFor] = useState<ConversationSummary | null>(null);
  const [composeMenuVisible, setComposeMenuVisible] = useState(false);

  /**
   * Loads both lists. If either RPC fails, switches to the error state
   * (which offers Retry) instead of showing a half-loaded screen. On success
   * it also refreshes the tab badge, since unread counts may have changed.
   * Wrapped in useCallback so it can be a stable dependency of the focus
   * effect below and be reused after each action.
   */
  const load = useCallback(async () => {
    if (!session) return;
    if (!hasLoadedRef.current) setLoading(true);
    const [inboxRes, requestsRes] = await Promise.all([
      supabase.rpc('list_conversations', { p_status: 'accepted' }),
      supabase.rpc('list_conversations', { p_status: 'request' }),
    ]);
    if (inboxRes.error || requestsRes.error) {
      setLoadError(true);
      setLoading(false);
      return;
    }
    // One extra query marks chats whose other person deleted their account,
    // so they show as "Deleted account" instead of a placeholder username.
    const [inbox, requests] = await Promise.all([
      flagDeletedConversationPeers((inboxRes.data as ConversationSummary[]) ?? []),
      flagDeletedConversationPeers((requestsRes.data as ConversationSummary[]) ?? []),
    ]);
    setLoadError(false);
    setConversations(inbox);
    setRequests(requests);
    hasLoadedRef.current = true;
    setLoading(false);
    refreshUnreadCount();
  // refreshUnreadCount comes from ChatProvider; session is the real dependency.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session]);

  // Reload whenever the tab gains focus, e.g. when coming back from a chat
  // where messages were read, so previews and unread markers are current.
  useFocusEffect(useCallback(() => { load(); }, [load]));

  async function onRefresh() {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  }

  /**
   * Accepts a message request: removes it from Requests right away, sets the
   * viewer's own membership row to 'accepted', then reloads so the
   * conversation appears in Inbox (or puts it back if the write failed).
   */
  async function acceptRequest(item: ConversationSummary) {
    setRequests((prev) => prev.filter((r) => r.conversation_id !== item.conversation_id));
    const { error } = await supabase.from('conversation_members').update({ status: 'accepted' }).eq('conversation_id', item.conversation_id).eq('user_id', session!.user.id);
    if (error) toast.error(friendlyError(error, "Couldn't accept the request. Try again."));
    else toast.success('Request accepted. The chat is in your inbox.');
    load();
  }
  /** Declines a message request: removes it locally, then calls the decline RPC. */
  async function declineRequest(item: ConversationSummary) {
    setRequests((prev) => prev.filter((r) => r.conversation_id !== item.conversation_id));
    const { error } = await supabase.rpc('decline_conversation_request', { p_conversation_id: item.conversation_id });
    if (error) {
      toast.error(friendlyError(error, "Couldn't decline the request. Try again."));
      load();
    }
  }

  /**
   * Runs the option picked in ConversationOptionsSheet for `optionsFor`.
   * Each pair of toggles (pin/unpin, mute/unmute, ...) maps to one
   * set_conversation_flag call with true or false. Every action except
   * delete reloads the list afterwards; delete asks for confirmation first
   * and reloads from inside the confirm handler. A failed call shows a toast.
   */
  async function handleAction(action: ConversationAction) {
    if (!optionsFor) return;
    const id = optionsFor.conversation_id;
    const setFlag = (flag: string, value: boolean) =>
      supabase.rpc('set_conversation_flag', { p_conversation_id: id, p_flag: flag, p_value: value });
    let result: { error: unknown } = { error: null };
    switch (action) {
      case 'pin': case 'unpin': result = await setFlag('pinned', action === 'pin'); break;
      case 'mute': case 'unmute': result = await setFlag('muted', action === 'mute'); break;
      case 'favorite': case 'unfavorite': result = await setFlag('favorite', action === 'favorite'); break;
      case 'archive': case 'unarchive': result = await setFlag('archived', action === 'archive'); break;
      case 'markUnread': result = await supabase.rpc('mark_conversation_unread', { p_conversation_id: id }); break;
      case 'clear': result = await supabase.rpc('clear_conversation', { p_conversation_id: id }); break;
      case 'delete':
        Alert.alert('Delete this chat?', 'It will be removed from your inbox. The other person keeps their copy.', [
          { text: 'Cancel', style: 'cancel' },
          { text: 'Delete', style: 'destructive', onPress: async () => {
            haptics.warning();
            const { error } = await supabase.rpc('delete_conversation', { p_conversation_id: id });
            if (error) toast.error(friendlyError(error, "Couldn't delete the chat. Try again."));
            load();
          } },
        ]);
        return;
    }
    if (result.error) toast.error(friendlyError(result.error, "That didn't work. Try again."));
    else if (action === 'archive') toast.show('Chat archived. Find it under the archive button.');
    load();
  }

  // The list shown depends on the active segment.
  const data = segment === 'Inbox' ? conversations : requests;

  // Rows: Inbox rows open the chat on tap and the options sheet on long
  // press; Request rows open the chat on tap and add Accept / Decline
  // buttons underneath (no long-press options).
  return (
    <ScreenBackground>
      {/* Header: title, archived + compose buttons, and the segmented
          control (Requests shows a count badge) */}
      <View style={[styles.header, { paddingTop: insets.top + theme.space[4] }]}>
        <View style={styles.titleRow}>
          <Text style={styles.title} accessibilityRole="header">Chat</Text>
          <View style={styles.headerBtns}>
            <IconButton icon="archive-outline" variant="outline" iconSize={18} onPress={() => router.push('/chat/archived')} accessibilityLabel="Archived chats" />
            <IconButton icon="create-outline" variant="outline" iconSize={20} onPress={() => setComposeMenuVisible(true)} accessibilityLabel="New message or group" />
          </View>
        </View>
        <SegmentedControl
          segments={SEGMENTS.map((s) => ({ key: s, label: s, badge: s === 'Requests' ? requests.length : 0 }))}
          value={segment}
          onChange={setSegment}
        />
      </View>

      {/* Body: loading skeleton, error with Retry, or the conversation list */}
      {loading ? (
        <ConversationRowSkeletonList />
      ) : loadError && data.length === 0 ? (
        <ErrorState message="Couldn't load your conversations. Check your connection." onRetry={load} />
      ) : (
        <FlatList
          data={data}
          keyExtractor={(item) => item.conversation_id}
          contentContainerStyle={styles.list}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={theme.color.gold} colors={[theme.color.gold]} progressBackgroundColor={theme.color.surface} />}
          renderItem={({ item }) =>
            segment === 'Inbox' ? (
              <ConversationRow
                item={item}
                myUserId={session!.user.id}
                onPress={() => router.push({ pathname: '/chat/[id]', params: { id: item.conversation_id } })}
                onLongPress={() => { haptics.tap(); setOptionsFor(item); }}
              />
            ) : (
              <View>
                <ConversationRow
                  item={item}
                  myUserId={session!.user.id}
                  onPress={() => router.push({ pathname: '/chat/[id]', params: { id: item.conversation_id } })}
                />
                <View style={styles.requestActions}>
                  <Button label="Accept" size="sm" haptic="success" style={styles.flex} onPress={() => acceptRequest(item)} />
                  <Button label="Decline" variant="ghost" size="sm" style={styles.flex} onPress={() => declineRequest(item)} />
                </View>
              </View>
            )
          }
          ItemSeparatorComponent={() => <View style={styles.separator} />}
          // Long-press is the only way into pin / mute / archive, so say so once.
          ListFooterComponent={segment === 'Inbox' && data.length > 0 ? <Text style={styles.hint}>Long-press a chat to pin, mute or archive it.</Text> : null}
          ListEmptyComponent={
            segment === 'Inbox' ? (
              <EmptyState icon="chatbubbles-outline" message="No conversations yet. Message a connection, or start a group for your next shoot." actionLabel="New message" onAction={() => router.push('/new-message')} />
            ) : (
              <EmptyState icon="mail-unread-outline" message="No message requests. Messages from people you're not connected with wait here first." />
            )
          }
        />
      )}

      {/* Long-press options for one conversation; the sheet's labels
          (pin vs unpin, etc.) follow that conversation's current flags */}
      {optionsFor && (
        <ConversationOptionsSheet
          visible={!!optionsFor}
          onClose={() => setOptionsFor(null)}
          onSelect={handleAction}
          isPinned={optionsFor.is_pinned}
          isMuted={optionsFor.is_muted}
          isFavorite={optionsFor.is_favorite}
          isArchived={optionsFor.is_archived}
        />
      )}

      {/* Compose menu from the header's pencil button */}
      <ActionSheet
        visible={composeMenuVisible}
        onClose={() => setComposeMenuVisible(false)}
        options={[
          { key: 'message', label: 'New message', icon: 'person-outline', onPress: () => router.push('/new-message') },
          { key: 'group', label: 'New group', icon: 'people-outline', onPress: () => router.push('/create-group') },
        ]}
      />
    </ScreenBackground>
  );
}

// Styles use design tokens (colors, fonts, radii, spacing) from constants/theme.ts.
const styles = StyleSheet.create({
  flex: { flex: 1 },
  // Header
  header: { paddingHorizontal: theme.space[6], paddingBottom: theme.space[2] },
  titleRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: theme.space[4] },
  title: { fontFamily: theme.font.display, fontSize: theme.type.h1, color: theme.color.cream },
  headerBtns: { flexDirection: 'row', gap: theme.space[2] },
  // List, separator, request Accept / Decline row and the long-press hint
  list: { paddingHorizontal: theme.space[5], paddingBottom: 110, flexGrow: 1 },
  separator: { height: 1, backgroundColor: theme.color.surface2, marginLeft: 62 },
  requestActions: { flexDirection: 'row', gap: theme.space[2], marginLeft: 62, marginBottom: theme.space[3], marginTop: -theme.space[1] },
  hint: { fontFamily: theme.font.bodyRegular, fontSize: theme.type.caption, color: theme.color.muted, textAlign: 'center', marginTop: theme.space[6] },
});
