/**
 * Route: /create-group, the "New group" chat creator.
 *
 * Purpose: name a group, pick members by searching people, and create the
 * group conversation. Opened from the Chat tab's "New group" action;
 * registered as a modal inside the signed-in-and-onboarded
 * `<Stack.Protected>` block in app/_layout.tsx.
 *
 * How it works:
 * - People search queries the `profiles` table on each keystroke of 2+
 *   characters (same query as app/new-message.tsx).
 * - Chosen people are kept in `selected` and shown as removable chips.
 * - "Create group" calls the `create_group_conversation` RPC with the name
 *   and member ids. Server-side it makes the caller the admin and adds each
 *   member (skipping blocked users), then returns the new conversation id.
 * - Ends with `router.replace` to /chat/[id] so Back from the new chat
 *   doesn't come back to this form.
 */
import { useState, useCallback } from 'react';
import { View, Text, TextInput, Pressable, FlatList, StyleSheet, ActivityIndicator, Alert } from 'react-native';
import { useRouter, Stack } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { supabase } from '@/lib/supabase';
import { profileSearchFilter } from '@/lib/profiles';
import { theme } from '@/constants/theme';
import { useAuth } from '@/context/AuthProvider';
import { Avatar } from '@/components/Avatar';
import { ScreenBackground } from '@/components/ScreenBackground';

/** One search result row from the `profiles` table. */
type Person = { id: string; username: string | null; full_name: string | null; avatar_url: string | null };

/**
 * Create-group screen: group name input, selected-member chips, people
 * search with checkboxes, and a pinned "Create group" button.
 */
export default function CreateGroupScreen() {
  const router = useRouter();
  const { session } = useAuth();
  // Form state: group name, search text/results, the chosen members, and
  // flags for the search spinner, search error and the create request.
  const [name, setName] = useState('');
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<Person[]>([]);
  const [selected, setSelected] = useState<Person[]>([]);
  const [loading, setLoading] = useState(false);
  const [searchError, setSearchError] = useState(false);
  const [creating, setCreating] = useState(false);

  /**
   * Searches profiles by username or full name (case-insensitive "contains"
   * via `ilike`, max 20, excluding yourself). Queries under 2 characters
   * clear the results instead. No debounce: each keystroke sends a request.
   */
  const search = useCallback(async (q: string) => {
    // Sanitised filter string (see lib/profiles.ts); null means the query is
    // too short once special characters are removed.
    const filter = profileSearchFilter(q);
    if (!session || !filter) {
      setResults([]);
      setSearchError(false);
      return;
    }
    setLoading(true);
    setSearchError(false);
    const { data, error } = await supabase
      .from('profiles')
      .select('id, username, full_name, avatar_url')
      .neq('id', session.user.id)
      .or(filter)
      .limit(20);
    if (error) {
      setSearchError(true);
      setLoading(false);
      return;
    }
    setResults((data as Person[]) ?? []);
    setLoading(false);
  }, [session]);

  /** Keeps the input controlled and fires a search for the new text. */
  function onChangeQuery(q: string) {
    setQuery(q);
    search(q);
  }

  /** Adds or removes a person from the member list (matched by id). */
  function toggleSelect(person: Person) {
    setSelected((prev) => prev.some((p) => p.id === person.id) ? prev.filter((p) => p.id !== person.id) : [...prev, person]);
  }

  /**
   * Validates (name required, at least one member), calls the
   * `create_group_conversation` RPC, and on success replaces this screen with
   * the new group chat. The `creating` check stops a double tap from
   * creating two groups.
   */
  async function createGroup() {
    if (!session || creating) return;
    if (name.trim().length === 0) {
      Alert.alert('Name your group', 'Give the group a name first.');
      return;
    }
    if (selected.length === 0) {
      Alert.alert('Add members', 'Add at least one person to the group.');
      return;
    }
    setCreating(true);
    const { data, error } = await supabase.rpc('create_group_conversation', {
      p_name: name.trim(),
      p_member_ids: selected.map((p) => p.id),
    });
    setCreating(false);
    if (error || !data) {
      Alert.alert('Could not create group', 'Please try again.');
      return;
    }
    router.replace({ pathname: '/chat/[id]', params: { id: data as string } });
  }

  // Keeps the native header (title set here). The Create button is absolutely
  // positioned at the bottom, so the results list has extra bottom padding.
  return (
    <ScreenBackground>
    <View style={styles.container}>
      <Stack.Screen options={{ title: 'New group' }} />
      {/* Group name. */}
      <TextInput
        style={styles.input}
        placeholder="Group name"
        placeholderTextColor={theme.color.muted}
        value={name}
        onChangeText={setName}
        maxLength={80}
        autoFocus
      />

      {/* Selected members as a horizontal row of removable chips. */}
      {selected.length > 0 && (
        <FlatList
          horizontal
          showsHorizontalScrollIndicator={false}
          data={selected}
          keyExtractor={(item) => item.id}
          contentContainerStyle={styles.chipRow}
          renderItem={({ item }) => {
            const label = item.username || item.full_name || 'traveler';
            return (
              <View style={styles.chip}>
                <Avatar uri={item.avatar_url} label={label} size={26} />
                <Text style={styles.chipText} numberOfLines={1}>{label}</Text>
                <Pressable onPress={() => toggleSelect(item)} accessibilityLabel={`Remove ${label}`} hitSlop={9}><Ionicons name="close" size={13} color={theme.color.muted} /></Pressable>
              </View>
            );
          }}
        />
      )}

      {/* People search, its loading / error states, and the results list. */}
      <TextInput
        style={styles.input}
        placeholder="Search people to add"
        placeholderTextColor={theme.color.muted}
        value={query}
        onChangeText={onChangeQuery}
      />
      {loading && <ActivityIndicator color={theme.color.gold} style={{ marginTop: 20 }} />}
      {searchError && !loading && (
        <View style={styles.searchErrorRow}>
          <Text style={styles.searchErrorText}>Couldn&apos;t search — try again.</Text>
          <Pressable onPress={() => search(query)}><Text style={styles.searchRetryText}>Retry</Text></Pressable>
        </View>
      )}
      <FlatList
        data={results}
        keyExtractor={(item) => item.id}
        contentContainerStyle={{ paddingTop: 12, paddingBottom: 100 }}
        renderItem={({ item }) => {
          // Tapping a row toggles membership; the trailing icon shows the state.
          const isSelected = selected.some((p) => p.id === item.id);
          const label = item.username || item.full_name || 'traveler';
          return (
            <Pressable style={styles.row} onPress={() => toggleSelect(item)}>
              <Avatar uri={item.avatar_url} label={label} size={44} />
              <View style={{ flex: 1 }}>
                <Text style={styles.name}>{item.full_name || label}</Text>
                {item.username && <Text style={styles.username}>@{item.username}</Text>}
              </View>
              <Ionicons name={isSelected ? 'checkmark-circle' : 'ellipse-outline'} size={22} color={isSelected ? theme.color.gold : theme.color.surface2} />
            </Pressable>
          );
        }}
        ListEmptyComponent={
          !loading && query.trim().length >= 2 ? <Text style={styles.emptyText}>No one found.</Text> : null
        }
      />

      {/* Create button, pinned to the bottom of the screen. */}
      <Pressable onPress={createGroup} disabled={creating} style={[styles.createBtn, creating && styles.createBtnDisabled]}>
        {creating ? <ActivityIndicator color={theme.color.dusk} /> : <Text style={styles.createBtnText}>Create group</Text>}
      </Pressable>
    </View>
    </ScreenBackground>
  );
}

// Styles use colour, font and radius tokens from constants/theme.ts.
const styles = StyleSheet.create({
  // Layout, inputs and member chips
  container: { flex: 1, padding: 20 },
  input: { backgroundColor: theme.color.surface, borderRadius: theme.radius.sm, padding: 12, borderWidth: 1, borderColor: theme.color.surface2, fontFamily: theme.font.bodyRegular, color: theme.color.cream, fontSize: theme.type.body, marginBottom: 12 },
  chipRow: { gap: 8, paddingBottom: 12 },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: theme.color.surface, borderRadius: theme.radius.pill, paddingVertical: 4, paddingHorizontal: 8, borderWidth: 1, borderColor: theme.color.surface2, maxWidth: 140 },
  chipText: { fontFamily: theme.font.bodyRegular, fontSize: theme.type.caption, color: theme.color.cream, flexShrink: 1 },
  // Search result rows and states
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10 },
  name: { fontFamily: theme.font.body, fontSize: theme.type.body, color: theme.color.cream },
  username: { fontFamily: theme.font.mono, fontSize: theme.type.micro, color: theme.color.gold, marginTop: 2 },
  searchErrorRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 12 },
  searchErrorText: { fontFamily: theme.font.bodyRegular, fontSize: theme.type.small, color: theme.color.muted },
  searchRetryText: { fontFamily: theme.font.body, fontSize: theme.type.small, color: theme.color.gold },
  emptyText: { fontFamily: theme.font.bodyRegular, fontSize: theme.type.small, color: theme.color.muted, textAlign: 'center', marginTop: 30 },
  // Pinned create button
  createBtn: { position: 'absolute', bottom: 24, left: 20, right: 20, backgroundColor: theme.color.gold, borderRadius: theme.radius.md, paddingVertical: 14, alignItems: 'center' },
  createBtnDisabled: { opacity: 0.6 },
  createBtnText: { fontFamily: theme.font.body, fontSize: theme.type.body, color: theme.color.dusk },
});
