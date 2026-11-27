/**
 * LightCard, "Light at this spot" on Spot detail.
 *
 * Purpose: the question a photographer actually has about a spot is "when is
 * the light good here?". This answers it for the spot's own coordinates:
 * the next golden or blue hour with a live countdown, the day drawn as a
 * strip (blue → golden → day → golden → blue) with a "now" marker, and the
 * exact morning and evening windows.
 *
 * Times are shown in the device's clock. When the spot is far enough east or
 * west to be in a different time zone, a "your time" note says so.
 *
 * States: skeleton while loading, a one-line error with Retry, then the card.
 */
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { theme } from '@/constants/theme';
import { Skeleton } from '@/components/Skeleton';
import { useSunTimes } from '@/hooks/useSunTimes';
import { dayProgress, dayWindows, formatClock, formatCountdown, nextWindow, type LightWindow } from '@/lib/lightWindows';

type Props = { lat: number; lng: number };

/** True when the spot's solar time is likely more than ~1.5 h from the device's clock. */
function inOtherTimeZone(lng: number, at: Date): boolean {
  const deviceOffsetH = -at.getTimezoneOffset() / 60;
  return Math.abs(lng / 15 - deviceOffsetH) > 1.5;
}

function range(w: LightWindow) {
  return `${formatClock(w.start)} – ${formatClock(w.end)}`;
}

export function LightCard({ lat, lng }: Props) {
  const { today, tomorrow, now, status, retry } = useSunTimes(lat, lng);

  if (status === 'loading' || status === 'idle') {
    return (
      <View style={styles.card}>
        <Skeleton width={120} height={10} />
        <Skeleton width="70%" height={18} style={styles.gapSm} />
        <Skeleton height={10} borderRadius={theme.radius.pill} style={styles.gapMd} />
      </View>
    );
  }
  if (status === 'error' || !today) {
    return (
      <View style={[styles.card, styles.errorRow]}>
        <Ionicons name="cloud-offline-outline" size={16} color={theme.color.muted} />
        <Text style={styles.errorText}>Couldn&apos;t load the light times for this spot.</Text>
        <Pressable onPress={retry} hitSlop={12} accessibilityRole="button" accessibilityLabel="Retry loading light times">
          <Text style={styles.retry}>Retry</Text>
        </Pressable>
      </View>
    );
  }

  const next = nextWindow(now, today, tomorrow);
  const windows = dayWindows(today);
  const [mBlue, mGold, eGold, eBlue] = windows;
  const progress = dayProgress(now, today);
  const showNow = now >= today.civilTwilightBegin && now <= today.civilTwilightEnd;
  const otherZone = inOtherTimeZone(lng, now);

  // Strip segment widths are proportional to each stretch's real duration.
  const ms = (a: Date, b: Date) => Math.max(1, b.getTime() - a.getTime());
  const segments = [
    { key: 'mb', flex: ms(mBlue.start, mBlue.end), style: styles.segBlue },
    { key: 'mg', flex: ms(mGold.start, mGold.end), style: styles.segGold },
    { key: 'day', flex: ms(mGold.end, eGold.start), style: styles.segDay },
    { key: 'eg', flex: ms(eGold.start, eGold.end), style: styles.segGold },
    { key: 'eb', flex: ms(eBlue.start, eBlue.end), style: styles.segBlue },
  ];

  const kindLabel = next ? (next.kind === 'golden' ? 'Golden hour' : 'Blue hour') : '';
  const headline = next
    ? next.active
      ? `${kindLabel} now · ends ${formatCountdown(now, next.end)}`
      : `${kindLabel} ${formatCountdown(now, next.start)}`
    : 'Light times for today';
  const nextIsTomorrow = next && next.start.getDate() !== now.getDate();
  const a11y = next
    ? `Light at this spot. ${headline}, ${nextIsTomorrow ? 'tomorrow ' : ''}from ${range(next)}. Morning golden hour ${range(mGold)}. Evening golden hour ${range(eGold)}.`
    : 'Light at this spot';

  return (
    <View style={styles.card} accessible accessibilityLabel={a11y}>
      <Text style={styles.eyebrow}>LIGHT AT THIS SPOT</Text>
      <View style={styles.headRow}>
        <Ionicons
          name={next?.kind === 'blue' ? 'moon' : 'sunny'}
          size={18}
          color={next?.kind === 'blue' ? theme.color.blueHourLight : theme.color.gold}
        />
        <Text style={styles.headline}>{headline}</Text>
      </View>
      {next && (
        <Text style={styles.sub}>
          {nextIsTomorrow ? 'Tomorrow · ' : ''}{range(next)}{otherZone ? ' · your time' : ''}
        </Text>
      )}

      {/* The day as a strip, first light to last light, with a "now" marker. */}
      <View style={styles.stripWrap}>
        <View style={styles.strip}>
          {segments.map((s) => <View key={s.key} style={[s.style, { flex: s.flex }]} />)}
        </View>
        {showNow && <View style={[styles.nowMarker, { left: `${progress * 100}%` }]} />}
      </View>
      <View style={styles.stripEnds}>
        <Text style={styles.endText}>{formatClock(today.civilTwilightBegin)}</Text>
        {showNow && <Text style={styles.nowText}>NOW</Text>}
        <Text style={styles.endText}>{formatClock(today.civilTwilightEnd)}</Text>
      </View>

      {/* Exact windows, morning and evening. */}
      <View style={styles.grid}>
        <WindowRow label="Morning" blue={mBlue} golden={mGold} />
        <WindowRow label="Evening" golden={eGold} blue={eBlue} />
      </View>
    </View>
  );
}

function WindowRow({ label, golden, blue }: { label: string; golden: LightWindow; blue: LightWindow }) {
  return (
    <View style={styles.row}>
      <Text style={styles.rowLabel}>{label}</Text>
      <View style={styles.rowItem}>
        <View style={[styles.dot, styles.segGold]} />
        <Text style={styles.rowTime}>{range(golden)}</Text>
      </View>
      <View style={styles.rowItem}>
        <View style={[styles.dot, styles.segBlue]} />
        <Text style={styles.rowTime}>{range(blue)}</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    marginTop: theme.space[4],
    padding: theme.space[4],
    borderRadius: theme.radius.md,
    backgroundColor: theme.color.surface,
    borderWidth: 1,
    borderColor: theme.color.surface2,
  },
  gapSm: { marginTop: theme.space[2] },
  gapMd: { marginTop: theme.space[4] },
  eyebrow: { fontFamily: theme.font.mono, fontSize: theme.type.micro, letterSpacing: 1.2, color: theme.color.gold },
  headRow: { flexDirection: 'row', alignItems: 'center', gap: theme.space[2], marginTop: theme.space[2] },
  headline: { flex: 1, fontFamily: theme.font.display, fontSize: theme.type.title, color: theme.color.cream },
  sub: { fontFamily: theme.font.mono, fontSize: theme.type.caption, color: theme.color.muted, marginTop: theme.space[1], marginLeft: 26 },
  stripWrap: { marginTop: theme.space[4], justifyContent: 'center' },
  strip: { flexDirection: 'row', height: 8, borderRadius: theme.radius.pill, overflow: 'hidden' },
  segBlue: { backgroundColor: theme.color.duskPurple },
  segGold: { backgroundColor: theme.color.gold },
  segDay: { backgroundColor: theme.color.surface2 },
  nowMarker: {
    position: 'absolute', width: 3, height: 16, marginLeft: -1.5, borderRadius: theme.radius.pill,
    backgroundColor: theme.color.cream, borderWidth: 1, borderColor: theme.color.dusk,
  },
  stripEnds: { flexDirection: 'row', justifyContent: 'space-between', marginTop: theme.space[1] + 2 },
  endText: { fontFamily: theme.font.mono, fontSize: theme.type.micro, color: theme.color.muted },
  nowText: { fontFamily: theme.font.mono, fontSize: theme.type.micro, color: theme.color.cream },
  grid: { marginTop: theme.space[3], gap: theme.space[2] },
  row: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', columnGap: theme.space[3], rowGap: theme.space[1] },
  rowLabel: { width: 64, fontFamily: theme.font.body, fontSize: theme.type.caption, color: theme.color.cream },
  rowItem: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  dot: { width: 8, height: 8, borderRadius: theme.radius.pill },
  rowTime: { fontFamily: theme.font.mono, fontSize: theme.type.caption, color: theme.color.muted },
  errorRow: { flexDirection: 'row', alignItems: 'center', gap: theme.space[2] },
  errorText: { flex: 1, fontFamily: theme.font.bodyRegular, fontSize: theme.type.small, color: theme.color.muted },
  retry: { fontFamily: theme.font.body, fontSize: theme.type.small, color: theme.color.gold },
});
