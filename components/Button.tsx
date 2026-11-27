/**
 * Button, the app's one text button. Use it instead of a hand-styled
 * Pressable + Text so every button has the same height, radius, pressed
 * state, loading spinner and haptic.
 *
 * Variants:
 * - primary: gold fill, the one main action on a screen or sheet
 * - secondary: gold outline, an alternative or supporting action
 * - ghost: hairline outline, muted text (Cancel, Decline, Clear)
 * - destructive: ember outline (Delete, Remove)
 *
 * Sizes: md (50pt, full-width form buttons) and sm (44pt pill, buttons inside
 * cards and rows). Both meet the 44pt touch minimum.
 *
 * The haptic fires on press-in so it lands with the finger, not after
 * release; pass `haptic={false}` for buttons that only navigate.
 */
import { ActivityIndicator, Pressable, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { theme } from '@/constants/theme';
import { haptics } from '@/lib/haptics';

type Variant = 'primary' | 'secondary' | 'ghost' | 'destructive';

type Props = {
  label: string;
  onPress: () => void;
  variant?: Variant;
  size?: 'md' | 'sm';
  icon?: keyof typeof Ionicons.glyphMap;
  loading?: boolean;
  disabled?: boolean;
  /** Which haptic to play; defaults to `tap`, or `warning` for destructive. */
  haptic?: keyof typeof haptics | false;
  style?: StyleProp<ViewStyle>;
  accessibilityLabel?: string;
  accessibilityHint?: string;
};

const FG: Record<Variant, string> = {
  primary: theme.color.dusk,
  secondary: theme.color.gold,
  ghost: theme.color.muted,
  destructive: theme.color.ember,
};

export function Button({
  label, onPress, variant = 'primary', size = 'md', icon, loading = false, disabled = false,
  haptic, style, accessibilityLabel, accessibilityHint,
}: Props) {
  const inactive = disabled || loading;
  const feel = haptic === undefined ? (variant === 'destructive' ? 'warning' : 'tap') : haptic;
  const fg = FG[variant];

  return (
    <Pressable
      onPress={onPress}
      onPressIn={() => { if (feel && !inactive) haptics[feel](); }}
      disabled={inactive}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityHint={accessibilityHint}
      accessibilityState={{ disabled: inactive, busy: loading }}
      style={({ pressed }) => [
        styles.base,
        size === 'md' ? styles.md : styles.sm,
        styles[variant],
        inactive && styles.inactive,
        pressed && styles.pressed,
        style,
      ]}
    >
      {loading ? (
        <ActivityIndicator size="small" color={fg} />
      ) : (
        <View style={styles.content}>
          {icon && <Ionicons name={icon} size={size === 'md' ? 17 : 15} color={fg} />}
          <Text style={[size === 'md' ? styles.labelMd : styles.labelSm, { color: fg }]} numberOfLines={1}>{label}</Text>
        </View>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  base: { alignItems: 'center', justifyContent: 'center', paddingHorizontal: theme.space[5] },
  md: { minHeight: 50, borderRadius: theme.radius.md },
  sm: { minHeight: theme.touch, borderRadius: theme.radius.pill, paddingHorizontal: theme.space[4] },
  primary: { backgroundColor: theme.color.gold },
  secondary: { borderWidth: 1, borderColor: theme.color.gold },
  ghost: { borderWidth: 1, borderColor: theme.color.surface2 },
  destructive: { borderWidth: 1, borderColor: theme.color.ember },
  inactive: { opacity: 0.5 },
  pressed: { opacity: 0.82, transform: [{ scale: 0.98 }] },
  content: { flexDirection: 'row', alignItems: 'center', gap: theme.space[2] },
  labelMd: { fontFamily: theme.font.body, fontSize: theme.type.body },
  labelSm: { fontFamily: theme.font.body, fontSize: theme.type.small },
});
