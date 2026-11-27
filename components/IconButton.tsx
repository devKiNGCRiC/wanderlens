/**
 * IconButton, every icon-only button in the app.
 *
 * `accessibilityLabel` is a required prop on purpose: an icon-only button with
 * no label is silent to a screen reader, and making TypeScript enforce it is
 * the only way that rule (.claude/rules/ui-ux.md) survives new code.
 *
 * The touch target is always at least 44pt: a smaller visual `size` gets the
 * difference back as hitSlop.
 *
 * Variants:
 * - scrim: translucent dusk circle, for controls laid over a photo or banner
 * - outline: hairline circle on a dark screen (header actions)
 * - surface: raised surface circle with a gold ring (secondary FAB)
 * - fab: ember circle with a shadow (the primary floating action)
 * - glass: frosted circle for the full-screen viewers
 * - plain: icon only
 */
import { Pressable, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { forwardRef } from 'react';
import { theme } from '@/constants/theme';
import { haptics } from '@/lib/haptics';

type Variant = 'scrim' | 'outline' | 'surface' | 'fab' | 'glass' | 'plain';

type Props = {
  icon: keyof typeof Ionicons.glyphMap;
  onPress: () => void;
  accessibilityLabel: string;
  accessibilityHint?: string;
  variant?: Variant;
  /** Visual diameter. Defaults to 44 (52 for fab). */
  size?: number;
  iconSize?: number;
  color?: string;
  /** Unread-style count in an ember dot at the top-right. Hidden at 0. */
  badge?: number;
  haptic?: keyof typeof haptics | false;
  disabled?: boolean;
  style?: StyleProp<ViewStyle>;
  /** Keep a real native view on Android, e.g. so the tour can measure it. */
  collapsable?: boolean;
};

export const IconButton = forwardRef<View, Props>(function IconButton(
  { icon, onPress, accessibilityLabel, accessibilityHint, variant = 'plain', size, iconSize, color, badge = 0, haptic = false, disabled = false, style, collapsable },
  ref,
) {
  const d = size ?? (variant === 'fab' ? 52 : theme.touch);
  const slop = Math.max(0, Math.ceil((theme.touch - d) / 2));
  const fg = color ?? (variant === 'surface' || variant === 'outline' ? theme.color.gold : theme.color.cream);

  return (
    <Pressable
      ref={ref}
      collapsable={collapsable}
      onPress={onPress}
      onPressIn={() => { if (haptic && !disabled) haptics[haptic](); }}
      disabled={disabled}
      hitSlop={slop}
      accessibilityRole="button"
      accessibilityLabel={badge > 0 ? `${accessibilityLabel}, ${badge} new` : accessibilityLabel}
      accessibilityHint={accessibilityHint}
      accessibilityState={{ disabled }}
      style={({ pressed }) => [
        styles.base,
        { width: d, height: d },
        styles[variant],
        disabled && styles.disabled,
        pressed && styles.pressed,
        style,
      ]}
    >
      <Ionicons name={icon} size={iconSize ?? Math.round(d * 0.45)} color={fg} />
      {badge > 0 && (
        <View style={styles.badge} pointerEvents="none">
          <Text style={styles.badgeText}>{badge > 9 ? '9+' : badge}</Text>
        </View>
      )}
    </Pressable>
  );
});

const styles = StyleSheet.create({
  base: { alignItems: 'center', justifyContent: 'center', borderRadius: theme.radius.pill },
  scrim: { backgroundColor: theme.color.scrim },
  outline: { borderWidth: 1, borderColor: theme.color.surface2 },
  surface: { backgroundColor: theme.color.surface, borderWidth: 1, borderColor: theme.color.gold },
  fab: {
    backgroundColor: theme.color.ember,
    shadowColor: theme.color.shadow, shadowOpacity: 0.3, shadowRadius: 8, shadowOffset: { width: 0, height: 4 }, elevation: 6,
  },
  glass: { backgroundColor: theme.color.glassStrong },
  plain: {},
  disabled: { opacity: 0.4 },
  pressed: { opacity: 0.75, transform: [{ scale: 0.94 }] },
  badge: {
    position: 'absolute', top: -2, right: -2, minWidth: 18, height: 18, paddingHorizontal: 4,
    borderRadius: theme.radius.pill, backgroundColor: theme.color.ember,
    alignItems: 'center', justifyContent: 'center', borderWidth: 1.5, borderColor: theme.color.dusk,
  },
  badgeText: { fontFamily: theme.font.body, fontSize: theme.type.micro, lineHeight: 13, color: theme.color.cream },
});
