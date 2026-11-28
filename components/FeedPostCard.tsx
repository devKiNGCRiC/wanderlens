/**
 * FeedPostCard, one post in the Feed tab's vertical list.
 *
 * Purpose: creator header, the photo carousel, the like / comment / save
 * row, then the like count, caption, comment link and time.
 *
 * Why a separate memoized component: the Feed holds up to 30 posts, and
 * liking or saving one changes screen state. With the row inline in
 * renderItem every visible post re-rendered on each tap; wrapped in
 * React.memo, only the post whose props actually changed does. That needs
 * stable props, so the Feed passes `photos` straight from its map (not a
 * freshly built array) and useCallback handlers that take the post's id.
 */
import { memo, useMemo } from 'react';
import { View, Text, Pressable, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { theme } from '@/constants/theme';
import { PhotoCarousel } from '@/components/PhotoCarousel';
import { Avatar } from '@/components/Avatar';
import { haptics } from '@/lib/haptics';
import { formatTimeAgo } from '@/lib/formatTimeAgo';
import type { SpotPhoto } from '@/lib/spotPhotos';

/**
 * One row from the explore_spots RPC: a spot plus its creator's profile
 * fields and aggregate like/comment counts, joined server-side.
 */
export type FeedPost = {
  id: string; title: string; genre: string | null; photo_url: string | null; created_by: string | null;
  creator_username: string | null; creator_name: string | null; creator_avatar: string | null;
  like_count: number; comment_count: number; created_at: string;
  // The creator deleted their account; distance only for the Nearby sort.
  creator_deleted: boolean; distance_m: number | null;
  // Where the photo was taken (explore_spots, migration 20260951000000). Optional so the
  // card still works against a database where that migration hasn't run yet.
  place_label?: string | null;
};

type Props = {
  post: FeedPost;
  // Display name for the creator (already "Deleted account" when relevant).
  name: string;
  // The spot's photos from spot_photos; undefined for spots posted before
  // multi-photo, which fall back to photo_url.
  photos: SpotPhoto[] | undefined;
  isLiked: boolean;
  isSaved: boolean;
  onLike: (post: FeedPost) => void;
  onSave: (spotId: string) => void;
  // `cover`: the photo URL that was tapped, carried into Spot detail.
  onOpenSpot: (spotId: string, cover?: string | null) => void;
  onOpenProfile: (userId: string) => void;
  onOpenLikers: (spotId: string) => void;
};

/** "850 m away" / "2.4 km away" for the Nearby sort. */
function formatDistance(meters: number) {
  return meters < 1000 ? `${Math.round(meters)} m away` : `${(meters / 1000).toFixed(meters < 10000 ? 1 : 0)} km away`;
}

function FeedPostCardInner({ post, name, photos, isLiked, isSaved, onLike, onSave, onOpenSpot, onOpenProfile, onOpenLikers }: Props) {
  // Built once per post/photos change, so the carousel's props stay stable too.
  const carouselPhotos = useMemo<SpotPhoto[]>(
    () => (photos && photos.length > 0 ? photos : post.photo_url ? [{ photo_url: post.photo_url, width: null, height: null }] : []),
    [photos, post.photo_url]
  );
  const likes = `${post.like_count} ${post.like_count === 1 ? 'like' : 'likes'}`;

  return (
    <View style={styles.card}>
      <Pressable
        style={styles.header}
        disabled={post.creator_deleted}
        accessibilityRole="button"
        accessibilityState={{ disabled: post.creator_deleted }}
        accessibilityLabel={[post.creator_deleted ? name : `${name}. Open profile`, post.place_label, post.genre].filter(Boolean).join('. ')}
        onPress={() => post.created_by && onOpenProfile(post.created_by)}>
        <Avatar uri={post.creator_deleted ? null : post.creator_avatar} label={name} size={34} />
        {/* Two lines: who, then where (and the genre) - for travel photos the place leads. */}
        <View style={styles.who}>
          <Text style={styles.creatorName} numberOfLines={1}>{name}</Text>
          {!!(post.place_label || post.genre) && (
            <View style={styles.subRow}>
              {post.place_label ? (
                <>
                  <Ionicons name="location-outline" size={11} color={theme.color.muted} />
                  <Text style={styles.place} numberOfLines={1}>{post.place_label}</Text>
                </>
              ) : null}
              {post.genre ? <Text style={styles.genre} numberOfLines={1}>{post.place_label ? `· ${post.genre}` : post.genre}</Text> : null}
            </View>
          )}
        </View>
        {post.distance_m != null && <Text style={styles.distance}>{formatDistance(post.distance_m)}</Text>}
      </Pressable>

      {/* Swipe through a multi-photo post; a tap opens the spot, a double tap likes it. */}
      <PhotoCarousel photos={carouselPhotos} height={320} style={styles.image} label={post.title} onPress={(i) => onOpenSpot(post.id, carouselPhotos[i]?.photo_url)} onDoubleTap={() => { if (!isLiked) onLike(post); else haptics.toggle(); }} />

      {/* Icons sit at their natural spacing; hitSlop grows each tap area to ~44pt without widening the gaps. */}
      <View style={styles.actionsRow}>
        <View style={styles.actionsLeft}>
          <Pressable onPress={() => onLike(post)} hitSlop={11} accessibilityRole="button" accessibilityState={{ selected: isLiked }} accessibilityLabel={isLiked ? 'Unlike' : 'Like'}>
            <Ionicons name={isLiked ? 'heart' : 'heart-outline'} size={23} color={isLiked ? theme.color.ember : theme.color.cream} />
          </Pressable>
          <Pressable onPress={() => onOpenSpot(post.id, carouselPhotos[0]?.photo_url)} hitSlop={11} accessibilityRole="button" accessibilityLabel="Comments">
            <Ionicons name="chatbubble-outline" size={21} color={theme.color.cream} />
          </Pressable>
        </View>
        <Pressable onPress={() => onSave(post.id)} hitSlop={11} accessibilityRole="button" accessibilityState={{ selected: isSaved }} accessibilityLabel={isSaved ? 'Unsave' : 'Save'}>
          <Ionicons name={isSaved ? 'bookmark' : 'bookmark-outline'} size={21} color={isSaved ? theme.color.gold : theme.color.cream} />
        </Pressable>
      </View>

      <View style={styles.body}>
        {/* Opens "Liked by"; nothing to show at zero. hitSlop instead of a tall box keeps the caption close. */}
        <Pressable
          onPress={() => onOpenLikers(post.id)}
          disabled={post.like_count === 0}
          hitSlop={{ top: 12, bottom: 8, left: 8, right: 16 }}
          style={styles.likeCountBtn}
          accessibilityRole="button"
          accessibilityState={{ disabled: post.like_count === 0 }}
          accessibilityLabel={`${likes}. See who liked this`}>
          <Text style={styles.likeCountText}>{likes}</Text>
        </Pressable>
        {!!post.title && (
          <Text style={styles.captionLine} numberOfLines={3}><Text style={styles.captionUsername}>{name} </Text>{post.title}</Text>
        )}
        {post.comment_count > 0 && (
          <Pressable onPress={() => onOpenSpot(post.id, carouselPhotos[0]?.photo_url)} hitSlop={{ top: 4, bottom: 8 }}>
            <Text style={styles.viewComments}>View all {post.comment_count} comments</Text>
          </Pressable>
        )}
        <Text style={styles.timeAgo}>{formatTimeAgo(post.created_at)}</Text>
      </View>
    </View>
  );
}

export const FeedPostCard = memo(FeedPostCardInner);

const styles = StyleSheet.create({
  card: { marginTop: 24, paddingHorizontal: 20 },
  header: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 10 },
  who: { flex: 1 },
  creatorName: { fontFamily: theme.font.body, fontSize: theme.type.small, color: theme.color.cream },
  subRow: { flexDirection: 'row', alignItems: 'center', gap: 3, marginTop: 1 },
  place: { flexShrink: 1, fontFamily: theme.font.bodyRegular, fontSize: theme.type.caption, color: theme.color.muted },
  genre: { flexShrink: 0, fontFamily: theme.font.mono, fontSize: theme.type.micro, color: theme.color.gold },
  distance: { fontFamily: theme.font.mono, fontSize: theme.type.caption, color: theme.color.muted, marginLeft: 'auto' },
  image: { borderRadius: theme.radius.md },
  actionsRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 12 },
  actionsLeft: { flexDirection: 'row', alignItems: 'center', gap: 16 },
  body: { marginTop: 8 },
  likeCountBtn: { alignSelf: 'flex-start' },
  likeCountText: { fontFamily: theme.font.body, fontSize: theme.type.small, color: theme.color.cream },
  captionLine: { fontFamily: theme.font.bodyRegular, fontSize: theme.type.small, color: theme.color.cream, marginTop: 4 },
  captionUsername: { fontFamily: theme.font.body },
  viewComments: { fontFamily: theme.font.bodyRegular, fontSize: theme.type.caption, color: theme.color.muted, marginTop: 4 },
  timeAgo: { fontFamily: theme.font.mono, fontSize: theme.type.micro, color: theme.color.muted, marginTop: 5, letterSpacing: 0.5 },
});
