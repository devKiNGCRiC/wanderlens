/**
 * App-wide haptic vocabulary, so every screen uses the same weight for the
 * same kind of action (.claude/rules/ui-ux.md: haptics on primary actions,
 * never on scroll or passive events).
 *
 * **Why a wrapper**: expo-haptics' impactAsync works on Android only by
 * simulating it through the Vibrator API, which its docs say is not
 * recommended. On Android this calls performAndroidHapticsAsync instead, which
 * uses the system's own haptic constants and needs no VIBRATE permission.
 * iOS keeps the Taptic Engine calls. Every call is fire-and-forget and
 * swallows errors: a missing haptic must never break the action it decorates.
 *
 * Vocabulary:
 * - tap: a light, everyday press (chip, segment, tab-like choice)
 * - toggle: a state flip the user cares about (like, save)
 * - success: an action completed (posted, connected, request sent)
 * - warning: a destructive confirmation was accepted
 * - error: an action failed
 */
import { Platform } from 'react-native';
import * as Haptics from 'expo-haptics';

function run(ios: () => Promise<void>, android: Haptics.AndroidHaptics) {
  const call = Platform.OS === 'android' ? () => Haptics.performAndroidHapticsAsync(android) : ios;
  if (Platform.OS !== 'ios' && Platform.OS !== 'android') return;
  call().catch(() => {});
}

export const haptics = {
  tap: () => run(() => Haptics.selectionAsync(), Haptics.AndroidHaptics.Segment_Tick),
  toggle: () => run(() => Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light), Haptics.AndroidHaptics.Context_Click),
  success: () => run(() => Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success), Haptics.AndroidHaptics.Confirm),
  warning: () => run(() => Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning), Haptics.AndroidHaptics.Long_Press),
  error: () => run(() => Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error), Haptics.AndroidHaptics.Reject),
};
