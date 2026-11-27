/**
 * FilterSheet, the Feed tab's bottom sheet for filtering by genre and time of day.
 *
 * Purpose: opened from the filter button on the Feed tab (app/(tabs)/index.tsx)
 * to narrow the vertical feed to one photography genre and/or one time of day.
 *
 * How it works:
 * - The Feed screen owns the applied `genre`/`time`. This sheet copies them
 *   into local "draft" state when it opens, so the user can toggle chips
 *   freely without changing the feed until they press Apply.
 * - Each group is single-select; tapping the selected chip again clears it (null).
 * - Apply hands both drafts back via `onApply` and closes. Closing any other
 *   way (backdrop, Android back) discards the draft.
 * - "Clear all" only resets the draft; it still needs Apply to take effect.
 */
import { useState, useEffect } from 'react';
import { Modal, View, Text, Pressable, StyleSheet } from 'react-native';
import Animated, { SlideInDown } from 'react-native-reanimated';
import { theme } from '@/constants/theme';
import { Chip } from '@/components/Chip';
import { Button } from '@/components/Button';

/** Genre chip labels; the chosen string is passed back to the Feed as-is. */
const GENRE_FILTERS = ['Street', 'Landscape', 'Portrait', 'Astro', 'Wildlife', 'Architecture', 'Travel'];
/** Time-of-day chip labels. */
const TIME_FILTERS = ['Morning', 'Afternoon', 'Evening', 'Night'];

/** `genre`/`time` are the currently applied filters (null = no filter). */
type Props = {
  visible: boolean;
  onClose: () => void;
  genre: string | null;
  time: string | null;
  onApply: (genre: string | null, time: string | null) => void;
};

export function FilterSheet({ visible, onClose, genre, time, onApply }: Props) {
  // Draft selections, edited in the sheet and only committed on Apply.
  const [localGenre, setLocalGenre] = useState(genre);
  const [localTime, setLocalTime] = useState(time);

  // Each time the sheet opens, re-sync the drafts with the applied filters so
  // an un-applied edit from a previous opening doesn't linger. Keyed on
  // `visible` only (genre/time are read but not listed as deps), so it runs
  // on open/close rather than whenever the parent's filters change.
  useEffect(() => {
    if (visible) { setLocalGenre(genre); setLocalTime(time); }
  }, [visible]);

  // Backdrop tap closes; the inner Pressable stops taps on the sheet itself
  // from bubbling to the backdrop. The Modal only fades (the dim backdrop
  // shouldn't slide up with the sheet); the sheet slides in on its own.
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose} statusBarTranslucent>
      <Pressable style={styles.backdrop} onPress={onClose} accessibilityLabel="Close filters">
        <Animated.View entering={SlideInDown.duration(260)}>
          <Pressable style={styles.sheet} onPress={(e) => e.stopPropagation()} accessible={false}>
            <View style={styles.handle} />
            <Text style={styles.heading} accessibilityRole="header">Filters</Text>

            {/* Genre chips: single-select, tap again to deselect */}
            <Text style={styles.label}>Genre</Text>
            <View style={styles.row}>
              {GENRE_FILTERS.map((g) => (
                <Chip key={g} label={g} tone="dusk" selected={localGenre === g} onPress={() => setLocalGenre(localGenre === g ? null : g)} />
              ))}
            </View>

            {/* Time-of-day chips: same toggle behaviour as genre */}
            <Text style={styles.label}>Time of day</Text>
            <View style={styles.row}>
              {TIME_FILTERS.map((t) => (
                <Chip key={t} label={t} tone="dusk" selected={localTime === t} onPress={() => setLocalTime(localTime === t ? null : t)} />
              ))}
            </View>

            {/* Footer: Clear resets the draft only; Apply commits it and closes */}
            <View style={styles.actions}>
              <Button label="Clear all" variant="ghost" style={styles.clear} onPress={() => { setLocalGenre(null); setLocalTime(null); }} />
              <Button label="Apply" style={styles.apply} onPress={() => { onApply(localGenre, localTime); onClose(); }} />
            </View>
          </Pressable>
        </Animated.View>
      </Pressable>
    </Modal>
  );
}

// Colors, fonts and radii come from theme tokens in constants/theme.ts.
const styles = StyleSheet.create({
  // Sheet chrome
  backdrop: { flex: 1, backgroundColor: theme.color.backdrop, justifyContent: 'flex-end' },
  sheet: { backgroundColor: theme.color.surface, borderTopLeftRadius: theme.radius.lg, borderTopRightRadius: theme.radius.lg, padding: theme.space[6], paddingBottom: theme.space[10], borderWidth: 1, borderColor: theme.color.surface2 },
  handle: { width: 40, height: 4, borderRadius: theme.radius.xs, backgroundColor: theme.color.surface2, alignSelf: 'center', marginBottom: theme.space[4] },
  heading: { fontFamily: theme.font.display, fontSize: theme.type.h2, color: theme.color.cream, marginBottom: theme.space[4] },
  label: { fontFamily: theme.font.body, fontSize: theme.type.small, color: theme.color.muted, marginBottom: theme.space[3], marginTop: theme.space[2] },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: theme.space[2], marginBottom: theme.space[2] },
  // Footer buttons (Apply is twice as wide as Clear)
  actions: { flexDirection: 'row', gap: theme.space[3], marginTop: theme.space[6] },
  clear: { flex: 1 },
  apply: { flex: 2 },
});
