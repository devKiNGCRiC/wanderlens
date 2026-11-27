/**
 * TabBar, the app's custom bottom tab bar ("the horizon").
 *
 * Purpose: the stock React Navigation bar had no motion and no brand. This
 * one keeps the same footprint (full width, TAB_COUNT equal slots,
 * TAB_BAR_BASE_HEIGHT + the bottom safe-area inset, so the first-run tour's
 * tab highlights still line up) and adds the golden-hour identity:
 *
 * - A faint gold horizon line along the top edge.
 * - A "sun": a short glowing gold bar on the horizon plus a soft gold halo
 *   behind the icon. It glides to the tapped tab on a spring, the way the sun
 *   moves along the horizon.
 * - The active icon switches from outline to filled (decided by each
 *   screen's tabBarIcon in app/(tabs)/_layout.tsx) and pops slightly.
 * - Badges scale in when the count changes instead of just appearing.
 * - A light haptic tick on press-down, on Android as well as iOS.
 *
 * Motion runs on the UI thread with Reanimated. With the OS "reduce motion"
 * setting on, the sun jumps instead of gliding and the icon doesn't pop.
 *
 * Tab press logic mirrors @react-navigation/bottom-tabs' own BottomTabBar
 * (v7): emit `tabPress` (cancellable), navigate if it wasn't prevented and
 * the tab isn't already focused, and emit `tabLongPress` on long press.
 */
import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View, useWindowDimensions, type LayoutChangeEvent } from 'react-native';
import { CommonActions } from '@react-navigation/native';
import type { BottomTabBarProps } from '@react-navigation/bottom-tabs';
import { LinearGradient } from 'expo-linear-gradient';
import Animated, {
  ZoomIn,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSequence,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { theme } from '@/constants/theme';
import { TAB_BAR_BASE_HEIGHT } from '@/constants/layout';
import { haptics } from '@/lib/haptics';

// The sun's glide: settles quickly with a hint of overshoot, like a camera pan
// that eases into place rather than snapping.
const GLIDE = { damping: 20, stiffness: 190, mass: 0.9 };

export function TabBar({ state, descriptors, navigation }: BottomTabBarProps) {
  const insets = useSafeAreaInsets();
  const { width: windowWidth } = useWindowDimensions();
  const reduceMotion = useReducedMotion();
  const [barWidth, setBarWidth] = useState(windowWidth);
  const slot = barWidth / state.routes.length;

  // Sun position: the left edge of the focused slot.
  const x = useSharedValue(state.index * slot);
  useEffect(() => {
    const target = state.index * slot;
    x.value = reduceMotion ? target : withSpring(target, GLIDE);
  }, [state.index, slot, reduceMotion, x]);

  const sunStyle = useAnimatedStyle(() => ({ transform: [{ translateX: x.value }] }));

  return (
    <View
      style={[styles.bar, { height: TAB_BAR_BASE_HEIGHT + insets.bottom, paddingBottom: insets.bottom }]}
      onLayout={(e: LayoutChangeEvent) => setBarWidth(e.nativeEvent.layout.width)}
      accessibilityRole="tablist"
    >
      {/* The horizon: a gold hairline that fades out toward both edges. */}
      <LinearGradient
        colors={['transparent', theme.color.goldLine, 'transparent']}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 0 }}
        style={styles.horizon}
        pointerEvents="none"
      />

      {/* The sun: slides as one piece. The halo sits behind the icon, the
          glowing bar rides on the horizon above it. */}
      <Animated.View style={[styles.sunTrack, { width: slot }, sunStyle]} pointerEvents="none">
        <View style={styles.sunBar} />
        <View style={styles.halo} />
      </Animated.View>

      {state.routes.map((route, index) => {
        const { options } = descriptors[route.key];
        const focused = state.index === index;
        const label = typeof options.title === 'string' ? options.title : route.name;
        const badge = options.tabBarBadge;
        const color = focused ? theme.color.gold : theme.color.muted;

        const onPress = () => {
          const event = navigation.emit({ type: 'tabPress', target: route.key, canPreventDefault: true });
          if (!focused && !event.defaultPrevented) {
            navigation.dispatch({ ...CommonActions.navigate(route.name, route.params), target: state.key });
          }
        };
        const onLongPress = () => navigation.emit({ type: 'tabLongPress', target: route.key });

        return (
          <Pressable
            key={route.key}
            onPress={onPress}
            onLongPress={onLongPress}
            onPressIn={() => haptics.tap()}
            style={styles.tab}
            accessibilityRole="tab"
            accessibilityState={{ selected: focused }}
            accessibilityLabel={
              options.tabBarAccessibilityLabel ?? (badge != null ? `${label}, ${badge} unread` : label)
            }
            testID={options.tabBarButtonTestID}
          >
            <TabIcon focused={focused} reduceMotion={reduceMotion}>
              {options.tabBarIcon?.({ focused, color, size: 23 })}
            </TabIcon>
            {badge != null && (
              // Keyed on the value so a new count remounts and pops in.
              <Animated.View key={String(badge)} entering={reduceMotion ? undefined : ZoomIn.springify().damping(12)} style={styles.badge}>
                <Text style={styles.badgeText}>{typeof badge === 'number' && badge > 99 ? '99+' : badge}</Text>
              </Animated.View>
            )}
            <Text style={[styles.label, focused && styles.labelActive]} numberOfLines={1}>
              {label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

/** Wraps a tab icon and gives it a small lift-and-pop when its tab becomes active. */
function TabIcon({ focused, reduceMotion, children }: { focused: boolean; reduceMotion: boolean; children: React.ReactNode }) {
  const scale = useSharedValue(1);
  const lift = useSharedValue(0);

  useEffect(() => {
    if (reduceMotion) return;
    if (focused) {
      scale.value = withSequence(withTiming(1.16, { duration: 110 }), withSpring(1, { damping: 9, stiffness: 240 }));
      lift.value = withSpring(-1.5, { damping: 14, stiffness: 220 });
    } else {
      lift.value = withSpring(0, { damping: 14, stiffness: 220 });
    }
  }, [focused, reduceMotion, scale, lift]);

  const style = useAnimatedStyle(() => ({ transform: [{ translateY: lift.value }, { scale: scale.value }] }));
  return <Animated.View style={style}>{children}</Animated.View>;
}

const HALO = 46;
const styles = StyleSheet.create({
  bar: {
    flexDirection: 'row',
    backgroundColor: theme.color.surface,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: theme.color.surface2,
  },
  horizon: { position: 'absolute', top: 0, left: 0, right: 0, height: 1 },
  sunTrack: { position: 'absolute', top: 0, left: 0, alignItems: 'center' },
  sunBar: {
    width: 26,
    height: 3,
    borderBottomLeftRadius: theme.radius.pill,
    borderBottomRightRadius: theme.radius.pill,
    backgroundColor: theme.color.gold,
    // The glow: a gold shadow (iOS) / colored elevation shadow (Android 9+).
    shadowColor: theme.color.gold,
    shadowOpacity: 0.9,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 1 },
    elevation: 4,
  },
  halo: {
    marginTop: 4,
    width: HALO,
    height: 30,
    borderRadius: theme.radius.pill,
    backgroundColor: theme.color.goldBadgeTint,
  },
  tab: { flex: 1, alignItems: 'center', paddingTop: 10, gap: 3 },
  label: { fontFamily: theme.font.bodyRegular, fontSize: theme.type.micro, color: theme.color.muted },
  labelActive: { fontFamily: theme.font.body, color: theme.color.gold },
  badge: {
    position: 'absolute',
    top: 5,
    left: '50%',
    marginLeft: 6,
    minWidth: 18,
    height: 18,
    paddingHorizontal: 4,
    borderRadius: theme.radius.pill,
    backgroundColor: theme.color.ember,
    borderWidth: 1.5,
    borderColor: theme.color.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badgeText: { fontFamily: theme.font.body, fontSize: theme.type.micro, lineHeight: 13, color: theme.color.cream },
});
