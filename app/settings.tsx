/**
 * Route: /settings, account and app settings (modal).
 *
 * Purpose: Sign out and Delete account used to sit in the Profile quick menu
 * next to Notes and Photo styles, one mis-tap away from an everyday action.
 * They now live here, grouped and separated from everyday items, with the
 * destructive ones at the bottom under "Account".
 *
 * Opened from the Profile menu. Registered as a modal under guard 2 in
 * app/_layout.tsx. The first-run tour isn't here because it runs over the
 * tab bar (TourProvider lives in app/(tabs)/_layout.tsx), so "App tour"
 * stays in the Profile menu.
 */
import { Alert, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Stack, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import Constants from 'expo-constants';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { theme } from '@/constants/theme';
import { ScreenBackground } from '@/components/ScreenBackground';
import { IconButton } from '@/components/IconButton';
import { useAuth } from '@/context/AuthProvider';
import { supabase } from '@/lib/supabase';
import { haptics } from '@/lib/haptics';

type Row = {
  key: string;
  label: string;
  icon: keyof typeof Ionicons.glyphMap;
  onPress: () => void;
  hint?: string;
  destructive?: boolean;
};

export default function Settings() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { session, signOut } = useAuth();
  const version = Constants.expoConfig?.version ?? '1.0.0';

  /** Confirms, then signs out. The auth guards handle the redirect. */
  function handleSignOut() {
    Alert.alert('Sign out?', undefined, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Sign out', style: 'destructive', onPress: () => { haptics.warning(); signOut(); } },
    ]);
  }

  /**
   * Confirms, then asks the `delete-account` Edge Function to delete the
   * account server-side. Only signs out if that call succeeds. This screen is
   * a native modal, where a toast would render behind it, so failure uses an Alert.
   */
  function handleDeleteAccount() {
    Alert.alert(
      'Delete your account?',
      'This permanently removes your profile, messages, connections, and saved items. Spots you added stay on the map, credited to "Deleted user." This can\'t be undone.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete account', style: 'destructive', onPress: async () => {
            haptics.warning();
            const { error } = await supabase.functions.invoke('delete-account');
            if (error) {
              Alert.alert('Could not delete your account', "Check your connection and try again.");
              return;
            }
            await signOut();
          },
        },
      ],
    );
  }

  const sections: { title: string; rows: Row[] }[] = [
    {
      title: 'Profile',
      rows: [
        { key: 'edit', label: 'Edit profile', icon: 'create-outline', hint: 'Name, photo, genres, next trip', onPress: () => router.push('/edit-profile') },
        { key: 'saved', label: 'Saved spots', icon: 'bookmark-outline', onPress: () => router.push('/saved') },
        { key: 'trails', label: 'My trails', icon: 'trail-sign-outline', onPress: () => router.push('/my-trails') },
      ],
    },
    {
      title: 'Wanderlens',
      rows: [
        { key: 'about', label: 'About Wanderlens', icon: 'information-circle-outline', hint: `Version ${version}`, onPress: () => router.push('/about') },
      ],
    },
    {
      title: 'Account',
      rows: [
        { key: 'signout', label: 'Sign out', icon: 'log-out-outline', onPress: handleSignOut },
        { key: 'delete', label: 'Delete account', icon: 'trash-outline', destructive: true, hint: 'Permanent. Removes your profile and messages.', onPress: handleDeleteAccount },
      ],
    },
  ];

  return (
    <ScreenBackground>
      <Stack.Screen options={{ headerShown: false }} />
      <View style={[styles.topBar, { paddingTop: insets.top + theme.space[2] }]}>
        <IconButton icon="chevron-back" variant="outline" iconSize={20} color={theme.color.cream} onPress={() => router.back()} accessibilityLabel="Back" />
        <Text style={styles.title} accessibilityRole="header">Settings</Text>
        <View style={styles.spacer} />
      </View>

      <ScrollView contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + theme.space[10] }]}>
        {session?.user.email ? (
          <Text style={styles.signedIn}>Signed in as {session.user.email}</Text>
        ) : null}

        {sections.map((section) => (
          <View key={section.title} style={styles.section}>
            <Text style={styles.sectionTitle} accessibilityRole="header">{section.title.toUpperCase()}</Text>
            <View style={styles.group}>
              {section.rows.map((row, i) => (
                <Pressable
                  key={row.key}
                  onPress={row.onPress}
                  style={({ pressed }) => [styles.row, i > 0 && styles.rowDivider, pressed && styles.rowPressed]}
                  accessibilityRole="button"
                  accessibilityLabel={row.label}
                  accessibilityHint={row.hint}
                >
                  <Ionicons name={row.icon} size={20} color={row.destructive ? theme.color.ember : theme.color.gold} />
                  <View style={styles.rowText}>
                    <Text style={[styles.rowLabel, row.destructive && styles.destructive]}>{row.label}</Text>
                    {row.hint ? <Text style={styles.rowHint}>{row.hint}</Text> : null}
                  </View>
                  {!row.destructive && <Ionicons name="chevron-forward" size={18} color={theme.color.muted} />}
                </Pressable>
              ))}
            </View>
          </View>
        ))}
      </ScrollView>
    </ScreenBackground>
  );
}

const styles = StyleSheet.create({
  topBar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: theme.space[4], paddingBottom: theme.space[3] },
  title: { fontFamily: theme.font.display, fontSize: theme.type.title, color: theme.color.cream },
  spacer: { width: theme.touch },
  content: { paddingHorizontal: theme.space[5] },
  signedIn: { fontFamily: theme.font.mono, fontSize: theme.type.caption, color: theme.color.muted, marginTop: theme.space[2], marginBottom: theme.space[2] },
  section: { marginTop: theme.space[5] },
  sectionTitle: { fontFamily: theme.font.mono, fontSize: theme.type.micro, letterSpacing: 1.2, color: theme.color.muted, marginBottom: theme.space[2], marginLeft: theme.space[1] },
  group: { backgroundColor: theme.color.surface, borderRadius: theme.radius.md, borderWidth: 1, borderColor: theme.color.surface2, overflow: 'hidden' },
  row: { flexDirection: 'row', alignItems: 'center', gap: theme.space[3], minHeight: 56, paddingHorizontal: theme.space[4], paddingVertical: theme.space[3] },
  rowDivider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: theme.color.surface2 },
  rowPressed: { backgroundColor: theme.color.surface2 },
  rowText: { flex: 1 },
  rowLabel: { fontFamily: theme.font.body, fontSize: theme.type.body, color: theme.color.cream },
  rowHint: { fontFamily: theme.font.bodyRegular, fontSize: theme.type.caption, color: theme.color.muted, marginTop: 2 },
  destructive: { color: theme.color.ember },
});
