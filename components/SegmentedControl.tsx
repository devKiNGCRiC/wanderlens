/**
 * SegmentedControl, the pill-shaped tab switcher at the top of Connect and
 * Chat. Each segment is a 44pt-tall tab with an optional ember count badge
 * (e.g. pending requests). Announced to screen readers as a tab list.
 */
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { theme } from '@/constants/theme';
import { haptics } from '@/lib/haptics';

export type Segment<K extends string> = { key: K; label: string; badge?: number };

type Props<K extends string> = {
  segments: readonly Segment<K>[];
  value: K;
  onChange: (key: K) => void;
};

export function SegmentedControl<K extends string>({ segments, value, onChange }: Props<K>) {
  return (
    <View style={styles.track} accessibilityRole="tablist">
      {segments.map((s) => {
        const active = s.key === value;
        const badge = s.badge ?? 0;
        return (
          <Pressable
            key={s.key}
            onPress={() => { if (!active) { haptics.tap(); onChange(s.key); } }}
            accessibilityRole="tab"
            accessibilityState={{ selected: active }}
            accessibilityLabel={badge > 0 ? `${s.label}, ${badge} pending` : s.label}
            style={({ pressed }) => [styles.segment, active && styles.active, pressed && !active && styles.pressed]}
          >
            <Text style={[styles.text, active && styles.textActive]} numberOfLines={1}>{s.label}</Text>
            {badge > 0 && (
              <View style={styles.badge}><Text style={styles.badgeText}>{badge > 9 ? '9+' : badge}</Text></View>
            )}
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  track: {
    flexDirection: 'row', backgroundColor: theme.color.surface, borderRadius: theme.radius.pill,
    padding: theme.space[1], borderWidth: 1, borderColor: theme.color.surface2,
  },
  segment: {
    flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 5,
    minHeight: 40, paddingHorizontal: theme.space[1], borderRadius: theme.radius.pill,
  },
  active: { backgroundColor: theme.color.gold },
  pressed: { backgroundColor: theme.color.surface2 },
  text: { fontFamily: theme.font.bodyRegular, fontSize: theme.type.small, color: theme.color.muted },
  textActive: { fontFamily: theme.font.body, color: theme.color.dusk },
  badge: {
    backgroundColor: theme.color.ember, borderRadius: theme.radius.pill, minWidth: 18, height: 18,
    alignItems: 'center', justifyContent: 'center', paddingHorizontal: 4,
  },
  badgeText: { fontFamily: theme.font.body, fontSize: theme.type.micro, lineHeight: 13, color: theme.color.cream },
});
