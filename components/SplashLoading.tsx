/**
 * SplashLoading, the branded "app is starting" view.
 *
 * Purpose: app/_layout.tsx keeps the native splash (dusk background + icon,
 * configured in app.json) up until the custom fonts have loaded, then hands
 * off to this screen while AuthProvider resolves the session. Because fonts
 * are guaranteed loaded by then, the wordmark is set in Fraunces like the
 * rest of the brand (before, it had to fall back to the system font).
 *
 * How it works: the shared ScreenBackground, a gold sun that slowly
 * "breathes" (scale + glow, on the UI thread), the wordmark and tagline.
 * With the OS reduce-motion setting on, the sun stays still.
 */
import { useEffect } from 'react';
import { View, Text, StyleSheet } from 'react-native';
import Animated, { Easing, useAnimatedStyle, useReducedMotion, useSharedValue, withRepeat, withTiming } from 'react-native-reanimated';
import { theme } from '@/constants/theme';
import { ScreenBackground } from '@/components/ScreenBackground';

export function SplashLoading() {
  const reduceMotion = useReducedMotion();
  const breath = useSharedValue(0);
  useEffect(() => {
    if (reduceMotion) return;
    breath.value = withRepeat(withTiming(1, { duration: 1400, easing: Easing.inOut(Easing.ease) }), -1, true);
  }, [reduceMotion, breath]);

  const sunStyle = useAnimatedStyle(() => ({ transform: [{ scale: 1 + breath.value * 0.08 }] }));
  const haloStyle = useAnimatedStyle(() => ({ opacity: 0.18 + breath.value * 0.22, transform: [{ scale: 1 + breath.value * 0.25 }] }));

  return (
    <ScreenBackground>
      <View style={styles.container} accessible accessibilityLabel="Wanderlens is loading" accessibilityRole="progressbar">
        <View style={styles.sunWrap}>
          <Animated.View style={[styles.halo, haloStyle]} />
          <Animated.View style={[styles.sun, sunStyle]} />
        </View>
        <Text style={styles.wordmark}>Wanderlens</Text>
        <Text style={styles.tagline}>GOLDEN HOUR · BLUE HOUR</Text>
      </View>
    </ScreenBackground>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  sunWrap: { width: 96, height: 96, alignItems: 'center', justifyContent: 'center', marginBottom: theme.space[6] },
  halo: { position: 'absolute', width: 96, height: 96, borderRadius: theme.radius.pill, backgroundColor: theme.color.gold },
  sun: { width: 44, height: 44, borderRadius: theme.radius.pill, backgroundColor: theme.color.gold },
  wordmark: { fontFamily: theme.font.display, fontSize: theme.type.display, color: theme.color.gold, letterSpacing: 0.5 },
  tagline: { fontFamily: theme.font.mono, fontSize: theme.type.micro, letterSpacing: 2, color: theme.color.muted, marginTop: theme.space[2] },
});
