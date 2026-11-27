/**
 * Chip, a selectable pill: filters, genres, single- and multi-select choices.
 *
 * Selected chips fill with gold. The visual height is 36pt; hitSlop takes
 * the touch target to 44pt without spreading rows of chips apart. Screen
 * readers hear the selected state, not just the label.
 */
import { Pressable, StyleSheet, Text } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { theme } from '@/constants/theme';
import { haptics } from '@/lib/haptics';

type Props = {
  label: string;
  selected: boolean;
  onPress: () => void;
  icon?: keyof typeof Ionicons.glyphMap;
  /** Background behind an unselected chip; `dusk` reads better inside a surface-colored sheet. */
  tone?: 'surface' | 'dusk';
  accessibilityLabel?: string;
};

export function Chip({ label, selected, onPress, icon, tone = 'surface', accessibilityLabel }: Props) {
  const fg = selected ? theme.color.dusk : theme.color.cream;
  return (
    <Pressable
      onPress={() => { haptics.tap(); onPress(); }}
      hitSlop={4}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ selected }}
      style={({ pressed }) => [
        styles.chip,
        tone === 'dusk' && styles.dusk,
        selected && styles.selected,
        pressed && styles.pressed,
      ]}
    >
      {icon && <Ionicons name={icon} size={14} color={fg} />}
      <Text style={[styles.text, selected && styles.textSelected]}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  chip: {
    flexDirection: 'row', alignItems: 'center', gap: theme.space[1] + 2, minHeight: 36,
    paddingHorizontal: 14, borderRadius: theme.radius.pill, borderWidth: 1,
    borderColor: theme.color.surface2, backgroundColor: theme.color.surface,
  },
  dusk: { backgroundColor: theme.color.dusk },
  selected: { backgroundColor: theme.color.gold, borderColor: theme.color.gold },
  pressed: { opacity: 0.8 },
  text: { fontFamily: theme.font.bodyRegular, fontSize: theme.type.small, color: theme.color.cream },
  textSelected: { fontFamily: theme.font.body, color: theme.color.dusk },
});
