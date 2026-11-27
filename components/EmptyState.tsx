/**
 * EmptyState and ErrorState: the designed "nothing here" and "that failed"
 * surfaces required by .claude/rules/ui-ux.md ("a sentence in the app's voice
 * plus the action that fills it"; "say what failed and offer retry").
 *
 * The icon sits in a viewfinder frame (the corner-bracket motif) so even an
 * empty screen looks like part of the app rather than a blank list.
 */
import { StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { theme } from '@/constants/theme';
import { Button } from '@/components/Button';

type Props = {
  icon: keyof typeof Ionicons.glyphMap;
  title?: string;
  message: string;
  actionLabel?: string;
  onAction?: () => void;
  /** Less vertical padding, for use inside a list below other content. */
  compact?: boolean;
};

export function EmptyState({ icon, title, message, actionLabel, onAction, compact = false }: Props) {
  return (
    <View style={[styles.wrap, compact && styles.compact]}>
      <View style={styles.frame} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        <View style={[styles.corner, styles.tl]} />
        <View style={[styles.corner, styles.tr]} />
        <View style={[styles.corner, styles.bl]} />
        <View style={[styles.corner, styles.br]} />
        <Ionicons name={icon} size={26} color={theme.color.gold} />
      </View>
      {title ? <Text style={styles.title} accessibilityRole="header">{title}</Text> : null}
      <Text style={styles.message}>{message}</Text>
      {actionLabel && onAction ? (
        <Button label={actionLabel} onPress={onAction} variant="secondary" size="sm" style={styles.action} />
      ) : null}
    </View>
  );
}

/** EmptyState preset for a failed load: names what failed and offers Retry. */
export function ErrorState({ message, onRetry, compact }: { message: string; onRetry: () => void; compact?: boolean }) {
  return <EmptyState icon="cloud-offline-outline" message={message} actionLabel="Retry" onAction={onRetry} compact={compact} />;
}

const C = 12;
const styles = StyleSheet.create({
  wrap: { alignItems: 'center', paddingHorizontal: theme.space[9], paddingVertical: theme.space[10] },
  compact: { paddingVertical: theme.space[6] },
  frame: { width: 64, height: 64, alignItems: 'center', justifyContent: 'center', marginBottom: theme.space[4] },
  corner: { position: 'absolute', width: C, height: C, borderColor: theme.color.gold, opacity: 0.7 },
  tl: { top: 0, left: 0, borderTopWidth: 1.5, borderLeftWidth: 1.5 },
  tr: { top: 0, right: 0, borderTopWidth: 1.5, borderRightWidth: 1.5 },
  bl: { bottom: 0, left: 0, borderBottomWidth: 1.5, borderLeftWidth: 1.5 },
  br: { bottom: 0, right: 0, borderBottomWidth: 1.5, borderRightWidth: 1.5 },
  title: { fontFamily: theme.font.display, fontSize: theme.type.title, color: theme.color.cream, textAlign: 'center', marginBottom: theme.space[2] },
  message: { fontFamily: theme.font.bodyRegular, fontSize: theme.type.small, lineHeight: 19, color: theme.color.muted, textAlign: 'center' },
  action: { marginTop: theme.space[5] },
});
