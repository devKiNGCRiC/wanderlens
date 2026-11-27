/**
 * TrailPlan pieces shown with an AI trail (trail generator and My Trails):
 *
 * - TrailPlanSummary: "4 stops · 6.4 km · about 2 h 10 min" plus when to set
 *   off so the last stop lands in golden hour, from the sun times at the
 *   trail's start.
 * - LegLabel: the small "1.2 km · 20 min walk" connector between stop cards.
 *
 * All distances are straight lines between stops with a detour factor for
 * walking time (lib/trailPlan.ts), and the copy says "about" / "estimate".
 */
import { StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { theme } from '@/constants/theme';
import { useSunTimes } from '@/hooks/useSunTimes';
import { formatDistance, formatDuration, legMeters, outingMinutes, suggestStart, walkingMinutes, DWELL_MIN, type LatLng } from '@/lib/trailPlan';

type Props = { stops: LatLng[]; from?: LatLng | null };

export function TrailPlanSummary({ stops, from }: Props) {
  const start = from ?? stops[0] ?? null;
  const { today, tomorrow, now, status } = useSunTimes(start?.lat, start?.lng);
  if (stops.length === 0) return null;

  const meters = legMeters(stops, from).reduce((a, b) => a + b, 0);
  const minutes = outingMinutes(stops, from);
  const suggestion = status === 'ready' && today ? suggestStart(now, minutes, today, tomorrow) : null;

  return (
    <View style={styles.card}>
      <View style={styles.statsRow}>
        <Stat icon="flag-outline" text={`${stops.length} stops`} />
        <Stat icon="walk-outline" text={formatDistance(meters)} />
        <Stat icon="time-outline" text={`about ${formatDuration(minutes)}`} />
      </View>
      <Text style={styles.note}>
        Straight-line estimate{from ? ' from where you are' : ''}, with {DWELL_MIN} min to shoot at each stop.
      </Text>
      {suggestion && (
        <View style={styles.lightRow} accessibilityLiveRegion="polite">
          <Ionicons name="sunny" size={16} color={theme.color.gold} />
          <Text style={styles.lightText}>{suggestion.text}</Text>
        </View>
      )}
    </View>
  );
}

function Stat({ icon, text }: { icon: keyof typeof Ionicons.glyphMap; text: string }) {
  return (
    <View style={styles.stat}>
      <Ionicons name={icon} size={14} color={theme.color.gold} />
      <Text style={styles.statText}>{text}</Text>
    </View>
  );
}

/** The connector between two stop cards: distance and walking time for that leg. */
export function LegLabel({ from, to }: { from: LatLng; to: LatLng }) {
  const m = legMeters([to], from)[0] ?? 0;
  return (
    <View style={styles.leg} accessibilityLabel={`Then about ${formatDistance(m)}, ${walkingMinutes(m)} minutes on foot`}>
      <View style={styles.legLine} />
      <Text style={styles.legText}>{formatDistance(m)} · ~{formatDuration(walkingMinutes(m))} walk</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    marginTop: theme.space[3], marginBottom: theme.space[4], padding: theme.space[4],
    borderRadius: theme.radius.md, backgroundColor: theme.color.surface, borderWidth: 1, borderColor: theme.color.surface2,
  },
  statsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: theme.space[4] },
  stat: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  statText: { fontFamily: theme.font.body, fontSize: theme.type.small, color: theme.color.cream },
  note: { fontFamily: theme.font.bodyRegular, fontSize: theme.type.caption, color: theme.color.muted, marginTop: theme.space[2] },
  lightRow: {
    flexDirection: 'row', gap: theme.space[2], marginTop: theme.space[3], paddingTop: theme.space[3],
    borderTopWidth: 1, borderTopColor: theme.color.surface2,
  },
  lightText: { flex: 1, fontFamily: theme.font.body, fontSize: theme.type.small, lineHeight: 19, color: theme.color.gold },
  leg: { flexDirection: 'row', alignItems: 'center', gap: theme.space[2], marginLeft: 23, marginTop: -theme.space[1], marginBottom: theme.space[2] },
  legLine: { width: 2, height: 18, borderRadius: theme.radius.pill, backgroundColor: theme.color.goldLine },
  legText: { fontFamily: theme.font.mono, fontSize: theme.type.micro, color: theme.color.muted },
});
