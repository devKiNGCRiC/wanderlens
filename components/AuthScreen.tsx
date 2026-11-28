/**
 * AuthScreen, the shared frame for the signed-out screens (log in, sign up,
 * forgot password, reset password).
 *
 * Purpose: the four screens each repeated the same wordmark, title and
 * styles, and only some of them scrolled out of the keyboard's way. This
 * gives them one header (a small gold sun, the Fraunces wordmark, an italic
 * title and optional subtitle) and a keyboard-aware scroll body, so a field
 * near the bottom is never hidden behind the keyboard.
 */
import type { ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { KeyboardAwareScrollView } from '@codler/react-native-keyboard-aware-scroll-view';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { theme } from '@/constants/theme';
import { ScreenBackground } from '@/components/ScreenBackground';

type Props = { title: string; subtitle?: string; children: ReactNode };

export function AuthScreen({ title, subtitle, children }: Props) {
  const insets = useSafeAreaInsets();
  return (
    <ScreenBackground>
      <KeyboardAwareScrollView
        contentContainerStyle={[styles.container, { paddingTop: insets.top + theme.space[10], paddingBottom: insets.bottom + theme.space[8] }]}
        enableOnAndroid
        extraScrollHeight={28}
        keyboardShouldPersistTaps="handled"
      >
        <View style={styles.header}>
          <View style={styles.sun} />
          <Text style={styles.wordmark}>Wanderlens</Text>
          <Text style={styles.title} accessibilityRole="header">{title}</Text>
          {subtitle ? <Text style={styles.subtitle}>{subtitle}</Text> : null}
        </View>
        {children}
      </KeyboardAwareScrollView>
    </ScreenBackground>
  );
}

const styles = StyleSheet.create({
  container: { flexGrow: 1, justifyContent: 'center', paddingHorizontal: theme.space[7] },
  header: { alignItems: 'center', marginBottom: theme.space[4] },
  sun: { width: 28, height: 28, borderRadius: theme.radius.pill, backgroundColor: theme.color.gold, marginBottom: theme.space[3], opacity: 0.9 },
  wordmark: { fontFamily: theme.font.display, fontSize: theme.type.h2, color: theme.color.gold },
  title: { fontFamily: theme.font.displayItalic, fontSize: theme.type.h1, color: theme.color.cream, textAlign: 'center', marginTop: theme.space[1] },
  subtitle: { fontFamily: theme.font.bodyRegular, fontSize: theme.type.small, lineHeight: 19, color: theme.color.muted, textAlign: 'center', marginTop: theme.space[2] },
});
