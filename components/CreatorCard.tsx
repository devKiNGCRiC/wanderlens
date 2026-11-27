/**
 * CreatorCard, "Shot by" on Spot detail: the person behind the spot, why you
 * two might get along, and a way to reach them.
 *
 * Purpose: every spot is a real photographer's tip, and the app exists to
 * help you meet them. This card turns a spot into an introduction: their
 * name and genres, shared reasons ("Both shoot Astro", "Both in Goa ·
 * 12–14 Mar"), and Connect / Message buttons that follow the connection
 * state (Connect → Request sent → Connected; Accept if they asked you).
 *
 * Hides itself on your own spots and for a deleted account.
 */
import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { theme } from '@/constants/theme';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/context/AuthProvider';
import { useConnection } from '@/hooks/useConnection';
import { matchReasons, type MatchProfile } from '@/lib/matchReasons';
import { formatUserType } from '@/lib/formatUserType';
import { Avatar } from '@/components/Avatar';
import { Button } from '@/components/Button';

type Props = { userId: string; name: string; avatarUrl: string | null };
type CreatorProfile = MatchProfile & { user_type: string | null; deleted_at: string | null };

export function CreatorCard({ userId, name, avatarUrl }: Props) {
  const router = useRouter();
  const { profile: me } = useAuth();
  const [creator, setCreator] = useState<CreatorProfile | null>(null);
  const conn = useConnection(userId);

  // The spot RPC only carries the creator's name and avatar; read the few
  // profile fields the card needs alongside it.
  useEffect(() => {
    let cancelled = false;
    supabase
      .from('profiles')
      .select('user_type, photography_genres, place_interests, home_city, trip_destinations, trip_start_date, trip_end_date, deleted_at')
      .eq('id', userId)
      .maybeSingle()
      .then(({ data }) => { if (!cancelled && data) setCreator(data as CreatorProfile); });
    return () => { cancelled = true; };
  }, [userId]);

  // Nothing to connect with on your own spot or a deleted account.
  if (conn.state === 'self' || creator?.deleted_at) return null;

  const typeLabel = formatUserType(creator?.user_type ?? null);
  const genres = creator?.photography_genres?.slice(0, 2).join(' · ');
  const meta = [typeLabel, genres].filter(Boolean).join(' · ');
  const reasons = creator ? matchReasons(me, creator, 2) : [];

  return (
    <View style={styles.card}>
      <Text style={styles.eyebrow}>SHOT BY</Text>
      <Pressable
        style={({ pressed }) => [styles.who, pressed && styles.pressed]}
        onPress={() => router.push({ pathname: '/user/[id]', params: { id: userId } })}
        accessibilityRole="button"
        accessibilityLabel={`${name}${meta ? `, ${meta}` : ''}. Open profile`}
      >
        <Avatar uri={avatarUrl} label={name} size={44} ring />
        <View style={styles.flex}>
          <Text style={styles.name} numberOfLines={1}>{name}</Text>
          {!!meta && <Text style={styles.meta} numberOfLines={1}>{meta}</Text>}
        </View>
        <Ionicons name="chevron-forward" size={18} color={theme.color.muted} />
      </Pressable>

      {reasons.length > 0 && (
        <View style={styles.reasons}>
          {reasons.map((r) => (
            <View key={r.kind} style={styles.reason}>
              <Ionicons name={r.kind === 'trip' ? 'airplane-outline' : r.kind === 'city' ? 'home-outline' : 'sparkles-outline'} size={12} color={theme.color.gold} />
              <Text style={styles.reasonText}>{r.text}</Text>
            </View>
          ))}
        </View>
      )}

      <View style={styles.actions}>
        {conn.state === 'loading' ? (
          <View style={[styles.flex, styles.placeholder]} />
        ) : conn.state === 'none' ? (
          <Button label="Connect" icon="person-add-outline" size="sm" style={styles.flex} loading={conn.busy} onPress={conn.connect} accessibilityLabel={`Connect with ${name}`} />
        ) : conn.state === 'outgoing' ? (
          <Button label="Request sent" icon="time-outline" variant="ghost" size="sm" style={styles.flex} loading={conn.busy} onPress={conn.cancel} accessibilityLabel={`Request sent to ${name}. Tap to cancel`} />
        ) : conn.state === 'incoming' ? (
          <Button label="Accept request" icon="checkmark" size="sm" haptic="success" style={styles.flex} loading={conn.busy} onPress={conn.accept} />
        ) : (
          <View style={[styles.flex, styles.connected]} accessibilityLabel={`Connected with ${name}`}>
            <Ionicons name="checkmark" size={14} color={theme.color.gold} />
            <Text style={styles.connectedText}>Connected</Text>
          </View>
        )}
        <Button label="Message" icon="chatbubble-outline" variant="secondary" size="sm" style={styles.flex} loading={conn.opening} haptic={false} onPress={conn.message} accessibilityLabel={`Message ${name}`} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    marginTop: theme.space[5], padding: theme.space[4], borderRadius: theme.radius.md,
    backgroundColor: theme.color.surface, borderWidth: 1, borderColor: theme.color.surface2,
  },
  flex: { flex: 1 },
  pressed: { opacity: 0.75 },
  eyebrow: { fontFamily: theme.font.mono, fontSize: theme.type.micro, letterSpacing: 1.2, color: theme.color.gold },
  who: { flexDirection: 'row', alignItems: 'center', gap: theme.space[3], marginTop: theme.space[3], minHeight: theme.touch },
  name: { fontFamily: theme.font.body, fontSize: theme.type.body, color: theme.color.cream },
  meta: { fontFamily: theme.font.mono, fontSize: theme.type.micro, color: theme.color.muted, marginTop: 2 },
  reasons: { flexDirection: 'row', flexWrap: 'wrap', gap: theme.space[2], marginTop: theme.space[3] },
  reason: {
    flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: theme.space[3], paddingVertical: 5,
    borderRadius: theme.radius.pill, backgroundColor: theme.color.goldBadgeTint,
  },
  reasonText: { fontFamily: theme.font.body, fontSize: theme.type.caption, color: theme.color.gold },
  actions: { flexDirection: 'row', gap: theme.space[2], marginTop: theme.space[4] },
  placeholder: { minHeight: theme.touch, borderRadius: theme.radius.pill, backgroundColor: theme.color.surface2 },
  connected: {
    minHeight: theme.touch, flexDirection: 'row', gap: 5, alignItems: 'center', justifyContent: 'center',
    borderRadius: theme.radius.pill, borderWidth: 1, borderColor: theme.color.gold,
  },
  connectedText: { fontFamily: theme.font.body, fontSize: theme.type.small, color: theme.color.gold },
});
