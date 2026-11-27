/**
 * ToastProvider + useToast(): short, non-blocking feedback that slides in
 * under the status bar and leaves on its own.
 *
 * **When to use which**: a toast for results ("Request sent", "Couldn't save
 * your note"); Alert.alert only to *confirm* something destructive before
 * doing it. A blocking Alert for a plain failure makes the user dismiss a
 * dialog just to learn something went wrong.
 *
 * One toast at a time: a new one replaces the current one. Error toasts play
 * the error haptic and success toasts the success haptic, so callers don't
 * have to. Screen readers hear the message via the live region.
 *
 * **Gotcha**: a React Native <Modal> renders in its own native window, so a
 * toast shown while a Modal is open appears behind it. Close the sheet first
 * (as ActionSheet already does before running an option).
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { AccessibilityInfo, Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, { FadeInUp, FadeOutUp } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { theme } from '@/constants/theme';
import { haptics } from '@/lib/haptics';

type Tone = 'info' | 'success' | 'error';
type Toast = { id: number; message: string; tone: Tone };
type ShowOptions = { tone?: Tone; durationMs?: number };

type ToastApi = {
  show: (message: string, options?: ShowOptions) => void;
  /** Shorthand for show(message, { tone: 'error' }). */
  error: (message: string) => void;
  /** Shorthand for show(message, { tone: 'success' }). */
  success: (message: string) => void;
};

const ToastContext = createContext<ToastApi | null>(null);

const ICON: Record<Tone, keyof typeof Ionicons.glyphMap> = {
  info: 'information-circle',
  success: 'checkmark-circle',
  error: 'alert-circle',
};
const ACCENT: Record<Tone, string> = {
  info: theme.color.gold,
  success: theme.color.success,
  error: theme.color.ember,
};

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const insets = useSafeAreaInsets();
  const [toast, setToast] = useState<Toast | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const nextId = useRef(0);

  const dismiss = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    setToast(null);
  }, []);

  const show = useCallback((message: string, { tone = 'info', durationMs }: ShowOptions = {}) => {
    if (timer.current) clearTimeout(timer.current);
    if (tone === 'error') haptics.error();
    else if (tone === 'success') haptics.success();
    AccessibilityInfo.announceForAccessibility(message);
    setToast({ id: ++nextId.current, message, tone });
    // Longer messages stay up longer: ~60ms per character, 2.5s to 6s.
    const ms = durationMs ?? Math.min(6000, Math.max(2500, message.length * 60));
    timer.current = setTimeout(() => setToast(null), ms);
  }, []);

  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);

  const api = useMemo<ToastApi>(() => ({
    show,
    error: (m) => show(m, { tone: 'error' }),
    success: (m) => show(m, { tone: 'success' }),
  }), [show]);

  return (
    <ToastContext.Provider value={api}>
      {children}
      <View pointerEvents="box-none" style={[styles.host, { top: insets.top + theme.space[2] }]}>
        {toast && (
          <Animated.View key={toast.id} entering={FadeInUp.duration(220)} exiting={FadeOutUp.duration(180)}>
            <Pressable
              onPress={dismiss}
              accessibilityRole="alert"
              accessibilityLiveRegion="polite"
              accessibilityHint="Tap to dismiss"
              style={[styles.toast, { borderLeftColor: ACCENT[toast.tone] }]}
            >
              <Ionicons name={ICON[toast.tone]} size={18} color={ACCENT[toast.tone]} />
              <Text style={styles.text}>{toast.message}</Text>
            </Pressable>
          </Animated.View>
        )}
      </View>
    </ToastContext.Provider>
  );
}

/** Must be called under <ToastProvider> (mounted in app/_layout.tsx). */
export function useToast(): ToastApi {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error('useToast must be used inside <ToastProvider>');
  return ctx;
}

const styles = StyleSheet.create({
  host: { position: 'absolute', left: theme.space[4], right: theme.space[4], zIndex: 1000, elevation: 1000 },
  toast: {
    flexDirection: 'row', alignItems: 'center', gap: theme.space[3],
    backgroundColor: theme.color.surface2, borderRadius: theme.radius.md, borderLeftWidth: 3,
    paddingVertical: theme.space[3], paddingHorizontal: theme.space[4], minHeight: theme.touch,
    shadowColor: theme.color.shadow, shadowOpacity: 0.35, shadowRadius: 12, shadowOffset: { width: 0, height: 6 }, elevation: 8,
  },
  text: { flex: 1, fontFamily: theme.font.body, fontSize: theme.type.small, lineHeight: 18, color: theme.color.cream },
});
