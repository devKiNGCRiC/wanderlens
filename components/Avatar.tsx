/**
 * Avatar, a person's round photo with an initial-letter fallback.
 *
 * Use this everywhere a profile picture appears, rather than re-building a
 * gold circle + Image + initial per screen. It uses expo-image, which caches
 * on disk (its default `cachePolicy`), so scrolling a list doesn't re-download
 * every face. `recyclingKey` blanks the view while a recycled row loads its
 * new photo, so a list never flashes the previous person's face.
 *
 * `ring` adds the gold outline used on Connect cards.
 */
import { StyleSheet, Text, View } from 'react-native';
import { Image } from 'expo-image';
import { theme } from '@/constants/theme';

type Props = {
  uri?: string | null;
  /** Display name; its first letter is the fallback, and it labels the image for screen readers. */
  label: string;
  size?: number;
  ring?: boolean;
};

export function Avatar({ uri, label, size = 42, ring = false }: Props) {
  const initial = label.charAt(0).toUpperCase() || '?';
  const circle = (
    <View style={[styles.circle, { width: size, height: size }]}>
      {uri ? (
        <Image
          source={{ uri }}
          style={styles.image}
          contentFit="cover"
          transition={120}
          recyclingKey={uri}
          accessibilityLabel={`${label}'s photo`}
        />
      ) : (
        <Text style={[styles.text, { fontSize: Math.round(size * 0.4) }]}>{initial}</Text>
      )}
    </View>
  );
  if (!ring) return circle;
  const outer = size + 8;
  return <View style={[styles.ring, { width: outer, height: outer }]}>{circle}</View>;
}

const styles = StyleSheet.create({
  circle: {
    borderRadius: theme.radius.pill,
    backgroundColor: theme.color.gold,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  ring: { borderRadius: theme.radius.pill, borderWidth: 2, borderColor: theme.color.gold, alignItems: 'center', justifyContent: 'center' },
  image: { width: '100%', height: '100%' },
  text: { fontFamily: theme.font.display, color: theme.color.dusk },
});
