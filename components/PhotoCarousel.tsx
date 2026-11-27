/**
 * PhotoCarousel, a swipeable strip of a spot's photos.
 *
 * Purpose: shows every photo of a multi-photo spot in the Feed and on Spot
 * Detail, while the map keeps showing only the hero. With a single photo it
 * renders a plain image with no chrome, so older one-photo spots look exactly
 * as they did before.
 *
 * How it works:
 * - A horizontal, paging FlatList; each page is exactly the measured width,
 *   so `getItemLayout` is exact and swipes snap one photo at a time.
 * - The width comes from onLayout, so it fits whatever padding the parent has.
 * - A "2/7" counter in IBM Plex Mono (metadata voice) plus page dots.
 * - Optional double-tap (`onDoubleTap`, used for like): a double tap fires it
 *   and bursts an ember heart over the photo. To tell a single tap from the
 *   first half of a double tap, a single tap waits DOUBLE_TAP_MS before
 *   running `onPress`, which is the trade-off every double-tap-to-like app makes.
 *   Without `onDoubleTap`, taps run immediately as before.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import Animated, { useAnimatedStyle, useReducedMotion, useSharedValue, withDelay, withSequence, withSpring, withTiming } from 'react-native-reanimated';
import { View, Text, Pressable, FlatList, StyleSheet, type LayoutChangeEvent, type NativeSyntheticEvent, type NativeScrollEvent, type StyleProp, type ViewStyle } from 'react-native';
import { Image } from 'expo-image';
import { theme } from '@/constants/theme';
import type { SpotPhoto } from '@/lib/spotPhotos';

type Props = {
  photos: SpotPhoto[];
  height: number;
  // Tapping a photo; receives its index (Spot Detail opens the viewer on it).
  onPress?: (index: number) => void;
  // Outer container style, e.g. a corner radius.
  style?: StyleProp<ViewStyle>;
  // Used in accessibility labels, e.g. the spot title.
  label?: string;
  // Called with the page index after a swipe settles (Spot Detail shows that photo's camera settings).
  onIndexChange?: (index: number) => void;
  // Double-tap on a photo (like). Turns on the heart burst and the single-tap delay.
  onDoubleTap?: () => void;
};

/** Max gap between the two taps of a double tap, ms. */
const DOUBLE_TAP_MS = 260;

export function PhotoCarousel({ photos, height, onPress, style, label = 'Spot photo', onIndexChange, onDoubleTap }: Props) {
  const [width, setWidth] = useState(0);
  const lastTap = useRef(0);
  const singleTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [burst, setBurst] = useState(0);
  useEffect(() => () => { if (singleTimer.current) clearTimeout(singleTimer.current); }, []);

  /** Routes a tap on photo `i` to onPress, or to onDoubleTap when it's the second tap of a pair. */
  const handleTap = useCallback((i: number) => {
    if (!onDoubleTap) { onPress?.(i); return; }
    const t = Date.now();
    if (t - lastTap.current < DOUBLE_TAP_MS) {
      lastTap.current = 0;
      if (singleTimer.current) clearTimeout(singleTimer.current);
      singleTimer.current = null;
      setBurst((b) => b + 1);
      onDoubleTap();
      return;
    }
    lastTap.current = t;
    if (onPress) singleTimer.current = setTimeout(() => { singleTimer.current = null; onPress(i); }, DOUBLE_TAP_MS);
  }, [onPress, onDoubleTap]);
  const tappable = !!onPress || !!onDoubleTap;
  const hint = onDoubleTap ? 'Double tap to like' : undefined;
  const [index, setIndex] = useState(0);

  const onLayout = useCallback((e: LayoutChangeEvent) => setWidth(e.nativeEvent.layout.width), []);
  // Settled page after a swipe; rounding absorbs sub-pixel offsets.
  const onMomentumEnd = useCallback((e: NativeSyntheticEvent<NativeScrollEvent>) => {
    if (width > 0) {
      const next = Math.round(e.nativeEvent.contentOffset.x / width);
      setIndex(next);
      onIndexChange?.(next);
    }
  }, [width, onIndexChange]);
  const getItemLayout = useCallback((_: ArrayLike<SpotPhoto> | null | undefined, i: number) => ({ length: width, offset: width * i, index: i }), [width]);
  const renderItem = useCallback(({ item, index: i }: { item: SpotPhoto; index: number }) => (
    <Pressable
      onPress={tappable ? () => handleTap(i) : undefined}
      disabled={!tappable}
      accessibilityRole={tappable ? 'imagebutton' : 'image'}
      accessibilityLabel={`${label}, photo ${i + 1} of ${photos.length}`}
      accessibilityHint={hint}
      accessibilityActions={onDoubleTap ? [{ name: 'like', label: 'Like' }] : undefined}
      onAccessibilityAction={onDoubleTap ? (e) => { if (e.nativeEvent.actionName === 'like') onDoubleTap(); } : undefined}
    >
      <Image source={{ uri: item.photo_url }} style={{ width, height }} contentFit="cover" transition={150} />
    </Pressable>
  ), [width, height, tappable, handleTap, label, photos.length, hint, onDoubleTap]);

  if (photos.length === 0) return null;

  // One photo: no list, no counter, identical to the pre-carousel layout.
  if (photos.length === 1) {
    return (
      <Pressable
        onPress={tappable ? () => handleTap(0) : undefined}
        disabled={!tappable}
        style={[styles.container, style]}
        accessibilityRole={tappable ? 'imagebutton' : 'image'}
        accessibilityLabel={label}
        accessibilityHint={hint}
        accessibilityActions={onDoubleTap ? [{ name: 'like', label: 'Like' }] : undefined}
        onAccessibilityAction={onDoubleTap ? (e) => { if (e.nativeEvent.actionName === 'like') onDoubleTap(); } : undefined}
      >
        <Image source={{ uri: photos[0].photo_url }} style={[styles.single, { height }]} contentFit="cover" transition={150} />
        {burst > 0 && <HeartBurst key={burst} />}
      </Pressable>
    );
  }

  return (
    <View style={[styles.container, { height }, style]} onLayout={onLayout}>
      {width > 0 && (
        <FlatList
          data={photos}
          keyExtractor={(p) => p.photo_url}
          renderItem={renderItem}
          horizontal
          pagingEnabled
          showsHorizontalScrollIndicator={false}
          getItemLayout={getItemLayout}
          onMomentumScrollEnd={onMomentumEnd}
          initialNumToRender={2}
          windowSize={3}
        />
      )}
      {burst > 0 && <HeartBurst key={burst} />}
      {/* Announced to screen readers as the page changes. */}
      <View style={styles.counter} pointerEvents="none" accessibilityLiveRegion="polite" accessibilityLabel={`Photo ${index + 1} of ${photos.length}`}>
        <Text style={styles.counterText}>{index + 1}/{photos.length}</Text>
      </View>
      <View style={styles.dotsRow} pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        <View style={styles.dots}>
          {photos.map((p, i) => <View key={p.photo_url} style={[styles.dot, i === index && styles.dotActive]} />)}
        </View>
      </View>
    </View>
  );
}

/**
 * The double-tap heart: pops in with a spring, holds a beat, then fades.
 * Remounted per tap (keyed by a counter), so every double tap replays it.
 */
function HeartBurst() {
  const reduceMotion = useReducedMotion();
  const scale = useSharedValue(reduceMotion ? 1 : 0.2);
  const opacity = useSharedValue(1);
  useEffect(() => {
    if (!reduceMotion) scale.value = withSequence(withSpring(1.15, { damping: 7, stiffness: 260 }), withSpring(1, { damping: 12 }));
    opacity.value = withDelay(reduceMotion ? 500 : 420, withTiming(0, { duration: 260 }));
  }, [reduceMotion, scale, opacity]);
  const style = useAnimatedStyle(() => ({ opacity: opacity.value, transform: [{ scale: scale.value }] }));
  return (
    <View style={styles.burstWrap} pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Animated.View style={[styles.burst, style]}>
        <Ionicons name="heart" size={92} color={theme.color.ember} />
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  burstWrap: { ...StyleSheet.absoluteFillObject, alignItems: 'center', justifyContent: 'center' },
  burst: { shadowColor: theme.color.shadow, shadowOpacity: 0.35, shadowRadius: 12, shadowOffset: { width: 0, height: 4 } },
  // surface shows while the width is measured and while each photo loads.
  container: { overflow: 'hidden', backgroundColor: theme.color.surface },
  single: { width: '100%' },
  counter: { position: 'absolute', top: 12, right: 12, backgroundColor: theme.color.photoScrim, borderRadius: theme.radius.lg, paddingHorizontal: 8, paddingVertical: 4 },
  counterText: { fontFamily: theme.font.mono, fontSize: theme.type.caption, color: theme.color.cream },
  // The dots sit on a scrim pill so they stay visible over snow, sky or sand.
  dotsRow: { position: 'absolute', bottom: 12, left: 0, right: 0, alignItems: 'center' },
  dots: { flexDirection: 'row', gap: 4, backgroundColor: theme.color.photoScrim, borderRadius: theme.radius.lg, paddingHorizontal: 8, paddingVertical: 4 },
  dot: { width: 6, height: 6, borderRadius: theme.radius.pill, backgroundColor: theme.color.dotInactive },
  dotActive: { backgroundColor: theme.color.gold, width: 16 },
});
