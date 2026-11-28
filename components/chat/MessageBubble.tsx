/**
 * MessageBubble, renders one message in a chat thread.
 *
 * Purpose: app/chat/[id].tsx renders one of these per row of its inverted
 * FlatList. A message can be one of eight types, and each has its own look
 * that leans on the app's photographer "field journal" style:
 * - text:     a speech bubble (gold for mine, dark surface for theirs), with
 *             an optional quoted reply above the text
 * - image:    a single polaroid-style framed photo with caption
 * - gallery:  several photos, as a tilted polaroid "collage" cluster or a
 *             square "grid", with a "+N" overlay when more are hidden
 * - spot:     a SpotPreviewCard for a shared community spot
 * - location: a LocationPreviewCard for a shared coordinate
 * - video:    a film-reel frame with sprocket holes and a play button
 * - voice:    a cassette-style player with a progress track
 * - document: a file card with an icon chosen from the file extension
 * Below the content come reaction chips and (text messages only) a
 * time / "Sending…" / retry line.
 *
 * How it works:
 * - Purely presentational apart from voice playback: all taps are reported
 *   through callback props, and the chat screen decides what to do (open a
 *   viewer, navigate to a spot, open maps, retry an upload, and so on).
 * - Optimistic sending: the screen inserts a message with pending=true
 *   before the upload finishes (showing spinners / "Sending…"), and sets
 *   failed=true if it errors, which dims the bubble and shows "tap to retry".
 * - Media source is `local_uri || media_url`: the local file while a message
 *   is still uploading, then the signed Storage URL once it comes back from
 *   the server.
 * - Voice playback uses expo-audio's createAudioPlayer, created lazily on the
 *   first tap. A module-level variable makes sure only one voice note plays
 *   at a time across the whole thread.
 * - Save-as-image support: for image and gallery messages the bubble also
 *   renders large, hidden copies of the content off-screen. The screen
 *   passes refs (polaroidRef, galleryRef, getAttachmentRef) to those views
 *   and captures them to a JPEG with react-native-view-shot via
 *   saveViewAsImage() in lib/media.ts.
 *
 * Gotchas:
 * - The type checks (isImage, isGallery, ...) are mutually exclusive and
 *   decide both which branch renders and whether the bottom meta row shows;
 *   adding a new message type means updating both places.
 * - `collapsable={false}` on the export views is required on Android,
 *   otherwise React Native may optimise away a View that only wraps others,
 *   and the capture ref would have nothing to capture.
 */
import { useEffect, useRef, useState, type RefObject } from 'react';
import { View, Text, Pressable, ActivityIndicator, StyleSheet } from 'react-native';
import { Image } from 'expo-image';
import { Ionicons } from '@expo/vector-icons';
import { createAudioPlayer, type AudioPlayer } from 'expo-audio';
import { theme } from '@/constants/theme';
import { SpotPreviewCard } from '@/components/chat/SpotPreviewCard';
import { LocationPreviewCard } from '@/components/chat/LocationPreviewCard';
import { describeMessage } from '@/lib/chatA11y';

/** One emoji reaction on a message: which emoji, and who added it. */
export type Reaction = { emoji: string; user_id: string };

/**
 * A chat message as the chat screen holds it in state. It combines columns
 * from the messages table (and joined sender / reply / spot fields from the
 * screen's fetch) with client-only fields for optimistic sending:
 * - pending / failed: local send status (not stored on the server).
 * - local_uri: the on-device file while an upload is in progress.
 * - media_path: Storage object path; media_url: its signed URL for display.
 * - reply_to_*: the quoted message this one replies to, if any.
 * - *_duration_seconds, file_name, file_size: type-specific metadata.
 * - gallery_layout / attachments: the photos of a 'gallery' message.
 * - shared_spot_* and location_*: payloads for 'spot' and 'location' messages.
 * message_type is optional; when absent the message renders as text.
 */
export type MessageItem = {
  id: string;
  sender_id: string;
  sender_username?: string | null;
  sender_full_name?: string | null;
  content: string | null;
  created_at: string;
  pending?: boolean;
  failed?: boolean;
  reply_to_id?: string | null;
  reply_to_content?: string | null;
  reply_to_sender_name?: string | null;
  reactions?: Reaction[];
  message_type?: 'text' | 'image' | 'gallery' | 'spot' | 'location' | 'video' | 'voice' | 'document';
  media_path?: string | null;
  media_url?: string | null;
  local_uri?: string | null;
  video_duration_seconds?: number | null;
  voice_duration_seconds?: number | null;
  file_name?: string | null;
  file_size?: number | null;
  gallery_layout?: 'collage' | 'grid' | null;
  attachments?: { id?: string; media_path?: string; media_url?: string; local_uri?: string }[];
  shared_spot_id?: string | null;
  shared_spot_title?: string | null;
  shared_spot_photo_url?: string | null;
  shared_spot_genre?: string | null;
  shared_spot_location_label?: string | null;
  location_lat?: number | null;
  location_lng?: number | null;
  location_label?: string | null;
};

/**
 * message: the message to render.
 * isMine: aligns right with the gold bubble when true, left otherwise.
 * myUserId: used to highlight reaction chips the current user added.
 * onRetry: re-sends a failed message.
 * onLongPress: opens MessageActionSheet (react / reply / save).
 * onToggleReaction: tapping an existing reaction chip adds/removes mine.
 * onPress*: tap handlers per content type; the image one also receives the
 *   gallery attachment index so the viewer knows which photo was tapped.
 * onSaveGallery: shows the small download button on gallery messages.
 * polaroidRef / galleryRef / getAttachmentRef: refs the screen captures to
 *   save styled images; only passed for image and gallery messages.
 */
type Props = {
  message: MessageItem;
  isMine: boolean;
  myUserId: string;
  /** Shown above the bubble — group threads only, never for your own messages. */
  senderLabel?: string;
  onRetry?: () => void;
  onLongPress?: () => void;
  onToggleReaction?: (emoji: string) => void;
  onPressImage?: (uri: string, attachmentIndex?: number) => void;
  onSaveGallery?: () => void;
  onPressSpot?: (spotId: string) => void;
  onPressLocation?: (lat: number, lng: number) => void;
  onPressVideo?: (uri: string) => void;
  onPressDocument?: (url: string) => void;
  polaroidRef?: RefObject<View | null>;
  galleryRef?: RefObject<View | null>;
  getAttachmentRef?: (index: number) => RefObject<View | null>;
};

// Collage layout: tilt angles (degrees) cycled across the mini polaroids so
// they look casually scattered, and how many sit in each row.
const CLUSTER_ROTATIONS = [-7, 5, -4, 6, -6, 4];
const CLUSTER_COLS = 3;

// Saves always target these larger off-screen renders, never the visible
// chat-bubble-sized ones — capturing the small on-screen view directly would
// save a low-resolution image regardless of the source photo's quality.
const EXPORT_SINGLE_SIZE = 640;
const EXPORT_MINI_SIZE = 260;
const EXPORT_GRID_CELL_SIZE = 320;

// Indices [0..6] used to draw the seven sprocket holes along each edge of
// the film-reel video frame.
const REEL_HOLES = Array.from({ length: 7 }, (_, i) => i);

// Shared across every voice bubble mounted in the thread — pressing play on
// one pauses whichever other voice message was playing, WhatsApp-style.
// (Declared with `let` outside the component so every instance sees the same
// variable; it is not React state, so changing it never re-renders anything.)
let activeVoicePlayer: AudioPlayer | null = null;

/** Formats seconds as m:ss, e.g. 75 -> "1:15". Used for video and voice lengths. */
function formatDuration(totalSeconds: number): string {
  const m = Math.floor(totalSeconds / 60);
  const s = Math.floor(totalSeconds % 60);
  return `${m}:${s.toString().padStart(2, '0')}`;
}

/** Human-readable file size for document cards: bytes, whole KB, or MB to 1 decimal. */
function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/**
 * Picks an Ionicons glyph for a document card from the file extension
 * (PDF, Word, spreadsheet, archive), with a generic attachment icon otherwise.
 */
function documentIcon(fileName: string | null | undefined): keyof typeof Ionicons.glyphMap {
  // Regex grabs the text after the last dot, e.g. "report.PDF" -> "pdf".
  const ext = fileName?.match(/\.([a-zA-Z0-9]+)$/)?.[1]?.toLowerCase();
  if (ext === 'pdf') return 'document-text-outline';
  if (ext && ['doc', 'docx'].includes(ext)) return 'document-outline';
  if (ext && ['xls', 'xlsx', 'csv'].includes(ext)) return 'grid-outline';
  if (ext && ['zip', 'rar', '7z'].includes(ext)) return 'archive-outline';
  return 'document-attach-outline';
}

/**
 * Splits an array into rows of `size` items, e.g. 5 photos with size 3 ->
 * [[a, b, c], [d, e]]. Used to lay the collage out row by row.
 */
function chunk<T>(items: T[], size: number): T[][] {
  const rows: T[][] = [];
  for (let i = 0; i < items.length; i += size) rows.push(items.slice(i, i + size));
  return rows;
}

/**
 * Turns the flat reaction list (one entry per user per emoji) into one entry
 * per emoji with the ids of everyone who used it. A Map keeps the emoji in
 * first-seen order. Returns [] when there are no reactions.
 */
function groupReactions(reactions: Reaction[] | undefined) {
  if (!reactions?.length) return [];
  const byEmoji = new Map<string, string[]>();
  for (const r of reactions) {
    const arr = byEmoji.get(r.emoji) ?? [];
    arr.push(r.user_id);
    byEmoji.set(r.emoji, arr);
  }
  return Array.from(byEmoji.entries()).map(([emoji, userIds]) => ({ emoji, userIds }));
}

/**
 * Renders one chat message, choosing the layout from message.message_type.
 * The only side effects are voice playback (native audio player) and the
 * callbacks it invokes on taps.
 */
export function MessageBubble({ message, isMine, myUserId, senderLabel, onRetry, onLongPress, onToggleReaction, onPressImage, onSaveGallery, onPressSpot, onPressLocation, onPressVideo, onPressDocument, polaroidRef, galleryRef, getAttachmentRef }: Props) {
  // Sent time in the device's locale, hours and minutes only (e.g. "14:05").
  const time = new Date(message.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  const grouped = groupReactions(message.reactions);
  // One sentence a screen reader says for the whole bubble (lib/chatA11y.ts).
  const spoken = describeMessage(message, { isMine, senderLabel, time });
  const hint = message.pending ? undefined : 'Long press for reply, react and more';
  // The visible "Tap to retry" link sits inside the bubble, which a screen
  // reader treats as one element, so a failed message also offers Retry as an action.
  const retryActions = message.failed && onRetry ? [{ name: 'retry', label: 'Retry sending' }] : undefined;
  const onA11yAction = (e: { nativeEvent: { actionName: string } }) => { if (e.nativeEvent.actionName === 'retry') onRetry?.(); };
  // One boolean per message type. Anything else (including a missing type) is text.
  const isImage = message.message_type === 'image';
  const isGallery = message.message_type === 'gallery';
  const isSpot = message.message_type === 'spot';
  const isLocation = message.message_type === 'location';
  const isVideo = message.message_type === 'video';
  const isVoice = message.message_type === 'voice';
  const isDocument = message.message_type === 'document';
  // Media to show for image/video/voice/document messages: the local file
  // while uploading, otherwise the signed URL. Despite the name it is used
  // for all four media types, not just images.
  const imageSrc = message.local_uri || message.media_url;
  // Gallery: the grid shows at most 4 photos, the collage at most 6. Any
  // extras are counted and shown as "+N" on the last visible photo.
  const attachments = message.attachments ?? [];
  const useGrid = message.gallery_layout === 'grid';
  const visibleAttachments = attachments.slice(0, useGrid ? 4 : 6);
  const extraCount = attachments.length - visibleAttachments.length;

  // Voice note playback state. The player lives in a ref because it is a
  // native object that must persist across renders without causing them;
  // voicePlaying / voicePosition are state because they drive the UI
  // (play/pause icon, progress bar, countdown).
  const voicePlayerRef = useRef<AudioPlayer | null>(null);
  const [voicePlaying, setVoicePlaying] = useState(false);
  const [voicePosition, setVoicePosition] = useState(0);

  // On unmount (e.g. the row scrolls out of the list), release the native
  // audio player and clear the shared "currently playing" slot if it was ours.
  useEffect(() => {
    return () => {
      if (activeVoicePlayer === voicePlayerRef.current) activeVoicePlayer = null;
      voicePlayerRef.current?.remove();
      voicePlayerRef.current = null;
    };
  }, []);

  /**
   * Play/pause handler for voice notes. Creates the audio player lazily on
   * the first tap (so rows that are never played never load audio), then
   * toggles it. Starting playback pauses any other voice note in the thread.
   */
  function toggleVoicePlayback() {
    // Nothing to play yet (no source, or still uploading).
    if (!imageSrc || message.pending) return;
    if (!voicePlayerRef.current) {
      const player = createAudioPlayer(imageSrc);
      // Mirror the native player's status into React state for the UI.
      // When the clip ends, rewind to the start so the next tap replays it,
      // and free the shared "active" slot.
      player.addListener('playbackStatusUpdate', (status) => {
        setVoicePosition(status.currentTime);
        setVoicePlaying(status.playing);
        if (status.didJustFinish) {
          setVoicePosition(0);
          player.seekTo(0);
          if (activeVoicePlayer === player) activeVoicePlayer = null;
        }
      });
      voicePlayerRef.current = player;
    }
    const player = voicePlayerRef.current;
    if (player.playing) {
      player.pause();
    } else {
      // Pause whichever other bubble is playing, then claim the slot and play.
      if (activeVoicePlayer && activeVoicePlayer !== player) activeVoicePlayer.pause();
      activeVoicePlayer = player;
      player.play();
    }
  }

  // Progress through the voice note as a 0..1 fraction for the track fill.
  // Clamped to 1 because the stored duration is rounded to whole seconds.
  const voiceDuration = message.voice_duration_seconds ?? 0;
  const voiceProgress = voiceDuration > 0 ? Math.min(voicePosition / voiceDuration, 1) : 0;

  // Layout: optional sender label, then exactly one content branch chosen by
  // type (gallery, spot, location, video, voice, document, else image/text),
  // then reactions, then the time/retry row for text messages.
  return (
    <View style={[styles.row, isMine ? styles.rowMine : styles.rowTheirs]}>
      {/* Sender name, group chats only (the screen omits it for my messages) */}
      {!!senderLabel && <Text style={styles.senderLabel}>{senderLabel}</Text>}
      {/* Content branch. Each branch's first child comment names the type it renders. */}
      {isGallery ? (
        <View style={styles.galleryOuter}>
        {/* GALLERY message: several photos as a grid or a polaroid collage.
            Visible part first, then an optional save button, then the
            hidden high-resolution copies used for saving. */}
        <View style={[useGrid ? styles.gridWrap : styles.galleryWrap, message.failed && styles.bubbleFailed]}>
          {/* Grid layout: up to 4 square cells in a 2x2 block */}
          {useGrid ? (
            <View style={styles.gridGroup}>
              {visibleAttachments.map((att, i) => {
                const src = att.local_uri || att.media_url;
                // Only the last visible cell carries the "+N more" overlay.
                const showMore = i === visibleAttachments.length - 1 && extraCount > 0;
                return (
                  <Pressable
                    key={att.id ?? att.media_path ?? i}
                    onLongPress={onLongPress}
                    delayLongPress={250}
                    onPress={src ? () => onPressImage?.(src, i) : undefined}
                    accessibilityRole="imagebutton"
                    accessibilityLabel={`${i === 0 ? spoken + ' ' : ''}Photo ${i + 1} of ${attachments.length}`}
                    style={styles.gridCell}>
                    {/* Photo, or a spinner placeholder until a URL is available */}
                    {src ? (
                      <Image source={{ uri: src }} style={styles.image} contentFit="cover" />
                    ) : (
                      <View style={[styles.image, styles.imagePlaceholder]}><ActivityIndicator size="small" color={theme.color.gold} /></View>
                    )}
                    {showMore && <View style={styles.galleryMoreOverlay}><Text style={styles.galleryMoreText}>+{extraCount}</Text></View>}
                  </Pressable>
                );
              })}
            </View>
          ) : (
            chunk(visibleAttachments, CLUSTER_COLS).map((row, rowIndex) => (
              <View key={rowIndex} style={[styles.clusterRow, rowIndex > 0 && styles.clusterRowOverlap]}>
                {/* Collage layout: rows of 3 tilted mini polaroids. Rows after
                    the first overlap upward, and photos after the first in a
                    row overlap leftward, via negative margins in the styles. */}
                {row.map((att, colIndex) => {
                  // Flat index across all rows, used for the tap index,
                  // "+N" check and rotation.
                  const i = rowIndex * CLUSTER_COLS + colIndex;
                  const src = att.local_uri || att.media_url;
                  const showMore = i === visibleAttachments.length - 1 && extraCount > 0;
                  const rotate = CLUSTER_ROTATIONS[i % CLUSTER_ROTATIONS.length];
                  return (
                    <Pressable
                      key={att.id ?? att.media_path ?? i}
                      onLongPress={onLongPress}
                      delayLongPress={250}
                      onPress={src ? () => onPressImage?.(src, i) : undefined}
                      accessibilityRole="imagebutton"
                      accessibilityLabel={`${i === 0 ? spoken + ' ' : ''}Photo ${i + 1} of ${attachments.length}`}
                      style={[colIndex > 0 && styles.miniPolaroidOverlap, { transform: [{ rotate: `${rotate}deg` }] }]}>
                      <View style={styles.miniPolaroid}>
                        <View style={styles.miniPhotoWrap}>
                          {src ? (
                            <Image source={{ uri: src }} style={styles.image} contentFit="cover" />
                          ) : (
                            <View style={[styles.image, styles.imagePlaceholder]}><ActivityIndicator size="small" color={theme.color.gold} /></View>
                          )}
                          {showMore && <View style={styles.galleryMoreOverlay}><Text style={styles.galleryMoreText}>+{extraCount}</Text></View>}
                        </View>
                      </View>
                    </Pressable>
                  );
                })}
              </View>
            ))
          )}
          {/* Footer: upload progress text, caption, then retry (failed) or time (sent) */}
          {message.pending && !message.failed && (
            <Text style={styles.galleryMeta}>Uploading {attachments.length} photos…</Text>
          )}
          {!!message.content && <Text style={styles.galleryCaption}>{message.content}</Text>}
          {message.failed ? (
            <Pressable onPress={onRetry} style={styles.polaroidRetryRow} hitSlop={8} accessibilityRole="button" accessibilityLabel="Not sent. Tap to retry">
              <Ionicons name="alert-circle-outline" size={11} color={theme.color.ember} />
              <Text style={styles.polaroidRetryText}>Failed — tap to retry</Text>
            </Pressable>
          ) : !message.pending ? (
            <Text style={styles.galleryMeta}>{time}</Text>
          ) : null}
        </View>
        {/* Small round download button pinned to the gallery's top-right
            corner, only once the message is fully sent */}
        {onSaveGallery && !message.pending && !message.failed && (
          <Pressable onPress={onSaveGallery} accessibilityLabel="Save gallery" hitSlop={9} style={styles.gallerySaveBtn}>
            <Ionicons name="download-outline" size={14} color={theme.color.cream} />
          </Pressable>
        )}

        {/* Hidden, much larger off-screen renders — every save (whole gallery
            or one photo) targets these, never the small visible cluster/grid
            above, so saved images aren't capped at chat-bubble resolution. */}
        {(galleryRef || getAttachmentRef) && (
          <View style={styles.hiddenExportLayer} pointerEvents="none">
            {/* Positioned 3000px above the screen so it is laid out and
                capturable but never visible; pointerEvents="none" keeps it
                from intercepting touches. */}
            {/* 1) Whole-gallery export: the same grid or collage as above,
                scaled up, on a dark backdrop, with the caption. Saved by the
                gallery download button (screen's handleSaveGallery). */}
            {galleryRef && (
              <View ref={galleryRef} collapsable={false} style={[useGrid ? styles.exportGridWrap : styles.exportGalleryWrap]}>
                {useGrid ? (
                  <View style={styles.exportGridGroup}>
                    {visibleAttachments.map((att, i) => {
                      const src = att.local_uri || att.media_url;
                      return (
                        <View key={`xg-${att.id ?? att.media_path ?? i}`} style={styles.exportGridCell}>
                          {src && <Image source={{ uri: src }} style={styles.image} contentFit="cover" />}
                        </View>
                      );
                    })}
                  </View>
                ) : (
                  chunk(visibleAttachments, CLUSTER_COLS).map((row, rowIndex) => (
                    <View key={rowIndex} style={[styles.exportClusterRow, rowIndex > 0 && styles.exportClusterRowOverlap]}>
                      {row.map((att, colIndex) => {
                        const i = rowIndex * CLUSTER_COLS + colIndex;
                        const src = att.local_uri || att.media_url;
                        const rotate = CLUSTER_ROTATIONS[i % CLUSTER_ROTATIONS.length];
                        return (
                          <View key={`xc-${att.id ?? att.media_path ?? i}`} style={[styles.exportMiniPolaroid, colIndex > 0 && styles.exportMiniPolaroidOverlap, { transform: [{ rotate: `${rotate}deg` }] }]}>
                            <View style={styles.exportMiniPhotoWrap}>
                              {src && <Image source={{ uri: src }} style={styles.image} contentFit="cover" />}
                            </View>
                          </View>
                        );
                      })}
                    </View>
                  ))
                )}
                {!!message.content && <Text style={styles.exportGalleryCaption}>{message.content}</Text>}
              </View>
            )}

            {/* 2) One standalone polaroid per visible photo, each with its own
                ref from getAttachmentRef(i). Used by "Save as polaroid" in the
                image viewer after tapping a single gallery photo. */}
            {getAttachmentRef && visibleAttachments.map((att, i) => {
              const src = att.local_uri || att.media_url;
              return (
                <View key={`xa-${att.id ?? att.media_path ?? i}`} ref={getAttachmentRef(i)} collapsable={false} style={styles.exportMiniPolaroidStandalone}>
                  <View style={styles.exportMiniPhotoWrap}>
                    {src && <Image source={{ uri: src }} style={styles.image} contentFit="cover" />}
                  </View>
                </View>
              );
            })}
          </View>
        )}
        </View>
      ) : isSpot ? (
        <View>
          {/* SPOT message: shared community spot card, optional note in a
              bubble beneath it, and the time */}
          <SpotPreviewCard
            title={message.shared_spot_title ?? null}
            photoUrl={message.shared_spot_photo_url ?? null}
            genre={message.shared_spot_genre ?? null}
            locationLabel={message.shared_spot_location_label ?? null}
            onPress={() => message.shared_spot_id && onPressSpot?.(message.shared_spot_id)}
          />
          {!!message.content && (
            <View style={[styles.bubble, isMine ? styles.bubbleMine : styles.bubbleTheirs, styles.spotCaptionBubble]}>
              <Text style={[styles.text, isMine ? styles.textMine : styles.textTheirs]}>{message.content}</Text>
            </View>
          )}
          <Text style={[styles.time, styles.spotTime, isMine && styles.spotTimeMine]}>{time}</Text>
        </View>
      ) : isLocation ? (
        <View>
          {/* LOCATION message: coordinate card (tap opens maps only when both
              lat and lng are present), optional note, and the time */}
          <LocationPreviewCard
            label={message.location_label ?? null}
            lat={message.location_lat ?? 0}
            lng={message.location_lng ?? 0}
            onPress={() => {
              if (message.location_lat != null && message.location_lng != null) onPressLocation?.(message.location_lat, message.location_lng);
            }}
          />
          {!!message.content && (
            <View style={[styles.bubble, isMine ? styles.bubbleMine : styles.bubbleTheirs, styles.spotCaptionBubble]}>
              <Text style={[styles.text, isMine ? styles.textMine : styles.textTheirs]}>{message.content}</Text>
            </View>
          )}
          <Text style={[styles.time, styles.spotTime, isMine && styles.spotTimeMine]}>{time}</Text>
        </View>
      ) : isVideo ? (
        <View>
          {/* VIDEO message: a film-reel frame (sprocket rows top and bottom)
              with a play button and duration badge. No thumbnail is shown;
              tapping opens VideoViewerModal via onPressVideo once uploaded. */}
          <Pressable
            onLongPress={onLongPress}
            delayLongPress={250}
            onPress={() => imageSrc && !message.pending && onPressVideo?.(imageSrc)}
            accessibilityRole="button" accessibilityLabel={spoken} accessibilityHint={hint} accessibilityActions={retryActions} onAccessibilityAction={onA11yAction}
            style={[styles.videoReelFrame, message.failed && styles.bubbleFailed]}>
            <View style={styles.reelPerforationRow}>
              {REEL_HOLES.map((i) => <View key={i} style={styles.reelHole} />)}
            </View>
            <View style={styles.reelBody}>
              {/* Spinner while uploading, play button otherwise */}
              {message.pending && !message.failed ? (
                <ActivityIndicator color={theme.color.cream} />
              ) : (
                <View style={styles.reelPlayBtn}><Ionicons name="play" size={20} color={theme.color.dusk} /></View>
              )}
              {message.video_duration_seconds != null && !message.pending && (
                <View style={styles.reelDurationBadge}>
                  <Text style={styles.reelDurationText}>{formatDuration(message.video_duration_seconds)}</Text>
                </View>
              )}
            </View>
            <View style={styles.reelPerforationRow}>
              {REEL_HOLES.map((i) => <View key={i} style={styles.reelHole} />)}
            </View>
          </Pressable>
          {/* Caption, then retry (failed) or time (sent); nothing while pending */}
          {!!message.content && <Text style={styles.galleryCaption}>{message.content}</Text>}
          {message.failed ? (
            <Pressable onPress={onRetry} style={styles.polaroidRetryRow} hitSlop={8} accessibilityRole="button" accessibilityLabel="Not sent. Tap to retry">
              <Ionicons name="alert-circle-outline" size={11} color={theme.color.ember} />
              <Text style={styles.polaroidRetryText}>Failed — tap to retry</Text>
            </Pressable>
          ) : !message.pending ? (
            <Text style={styles.galleryMeta}>{time}</Text>
          ) : null}
        </View>
      ) : isVoice ? (
        <View>
          {/* VOICE message: cassette-style player. Tap toggles playback in
              place (no parent callback); long-press opens the action sheet. */}
          <Pressable
            onLongPress={onLongPress}
            delayLongPress={250}
            onPress={toggleVoicePlayback}
            accessibilityRole="button" accessibilityLabel={spoken} accessibilityHint={hint} accessibilityActions={retryActions} onAccessibilityAction={onA11yAction}
            style={[styles.voiceCassette, message.failed && styles.bubbleFailed]}>
            <View style={styles.voicePlayBtn}>
              {/* Spinner while uploading or while the signed URL hasn't
                  arrived yet; otherwise play/pause */}
              {(message.pending || (!imageSrc && !message.failed)) ? (
                <ActivityIndicator size="small" color={theme.color.dusk} />
              ) : (
                <Ionicons name={voicePlaying ? 'pause' : 'play'} size={16} color={theme.color.dusk} />
              )}
            </View>
            {/* "Tape" track: grey line, gold fill sized by playback progress,
                and a reel dot at each end */}
            <View style={styles.voiceTrack}>
              <View style={styles.voiceTrackLine} />
              <View style={[styles.voiceTrackFill, { width: `${voiceProgress * 100}%` }]} />
              <View style={styles.voiceReelDot} />
              <View style={[styles.voiceReelDot, styles.voiceReelDotRight]} />
            </View>
            {/* Duration: full length when idle, remaining time once started */}
            {message.voice_duration_seconds != null && (
              <Text style={styles.voiceDuration}>
                {formatDuration(voicePlaying || voicePosition > 0 ? Math.max(0, Math.round(voiceDuration - voicePosition)) : voiceDuration)}
              </Text>
            )}
          </Pressable>
          {message.failed ? (
            <Pressable onPress={onRetry} style={styles.polaroidRetryRow} hitSlop={8} accessibilityRole="button" accessibilityLabel="Not sent. Tap to retry">
              <Ionicons name="alert-circle-outline" size={11} color={theme.color.ember} />
              <Text style={styles.polaroidRetryText}>Failed — tap to retry</Text>
            </Pressable>
          ) : !message.pending ? (
            <Text style={styles.galleryMeta}>{time}</Text>
          ) : null}
        </View>
      ) : isDocument ? (
        <View>
          {/* DOCUMENT message: file card with type icon, name and size. Tap
              hands the URL to onPressDocument (the screen opens it with
              Linking) once the upload has finished. */}
          <Pressable
            onLongPress={onLongPress}
            delayLongPress={250}
            onPress={() => imageSrc && !message.pending && onPressDocument?.(imageSrc)}
            accessibilityRole="button" accessibilityLabel={spoken} accessibilityHint={hint} accessibilityActions={retryActions} onAccessibilityAction={onA11yAction}
            style={[styles.documentCard, message.failed && styles.bubbleFailed]}>
            <View style={styles.documentIconWrap}>
              {message.pending && !message.failed ? (
                <ActivityIndicator size="small" color={theme.color.dusk} />
              ) : (
                <Ionicons name={documentIcon(message.file_name)} size={20} color={theme.color.dusk} />
              )}
            </View>
            <View style={styles.documentInfo}>
              <Text style={styles.documentName} numberOfLines={1}>{message.file_name ?? 'File'}</Text>
              {message.file_size != null && <Text style={styles.documentSize}>{formatFileSize(message.file_size)}</Text>}
            </View>
            {!message.pending && <Ionicons name="open-outline" size={16} color={theme.color.muted} />}
          </Pressable>
          {message.failed ? (
            <Pressable onPress={onRetry} style={styles.polaroidRetryRow} hitSlop={8} accessibilityRole="button" accessibilityLabel="Not sent. Tap to retry">
              <Ionicons name="alert-circle-outline" size={11} color={theme.color.ember} />
              <Text style={styles.polaroidRetryText}>Failed — tap to retry</Text>
            </Pressable>
          ) : !message.pending ? (
            <Text style={styles.galleryMeta}>{time}</Text>
          ) : null}
        </View>
      ) : (
        <>
        {/* IMAGE or TEXT message. They share one Pressable: long-press opens
            the action sheet for both, tap opens the viewer for images only. */}
        <Pressable onLongPress={onLongPress} delayLongPress={250} onPress={isImage && imageSrc ? () => onPressImage?.(imageSrc) : undefined} accessibilityRole="button" accessibilityLabel={spoken} accessibilityHint={hint} accessibilityActions={retryActions} onAccessibilityAction={onA11yAction}>
          {/* Image: a single polaroid with photo, italic caption, and a
              "Sending…"/time line or a retry link */}
          {isImage ? (
            <View style={[styles.polaroidFrame, message.failed && styles.bubbleFailed]}>
              <View style={styles.polaroidPhotoWrap}>
                {imageSrc ? (
                  <Image source={{ uri: imageSrc }} style={styles.image} contentFit="cover" />
                ) : (
                  <View style={[styles.image, styles.imagePlaceholder]}><ActivityIndicator color={theme.color.gold} /></View>
                )}
                {/* Dim overlay + spinner over the local preview while uploading */}
                {message.pending && !message.failed && (
                  <View style={styles.uploadingOverlay}><ActivityIndicator color={theme.color.cream} /></View>
                )}
              </View>
              {!!message.content && <Text style={styles.polaroidCaption}>{message.content}</Text>}
              {message.failed ? (
                <Pressable onPress={onRetry} style={styles.polaroidRetryRow} hitSlop={8} accessibilityRole="button" accessibilityLabel="Not sent. Tap to retry">
                  <Ionicons name="alert-circle-outline" size={11} color={theme.color.ember} />
                  <Text style={styles.polaroidRetryText}>Failed — tap to retry</Text>
                </Pressable>
              ) : (
                <Text style={styles.polaroidMeta}>{message.pending ? 'Sending…' : time}</Text>
              )}
            </View>
          ) : (
            <View style={[styles.bubble, isMine ? styles.bubbleMine : styles.bubbleTheirs, message.failed && styles.bubbleFailed]}>
              {/* Text: optional one-line quote of the message being replied to, then the text */}
              {message.reply_to_content && (
                <View style={[styles.replyQuote, isMine && styles.replyQuoteMine]}>
                  <Text style={[styles.replyQuoteName, isMine && styles.replyQuoteNameMine]} numberOfLines={1}>
                    {message.reply_to_sender_name || 'traveler'}
                  </Text>
                  <Text style={[styles.replyQuoteText, isMine && styles.replyQuoteTextMine]} numberOfLines={1}>
                    {message.reply_to_content}
                  </Text>
                </View>
              )}
              <Text style={[styles.text, isMine ? styles.textMine : styles.textTheirs]}>{message.content}</Text>
            </View>
          )}
        </Pressable>

        {/* Hidden large polaroid (640px photo) for "Save as polaroid" on
            single images; captured through polaroidRef by the screen. */}
        {isImage && polaroidRef && (
          <View style={styles.hiddenExportLayer} pointerEvents="none">
            <View ref={polaroidRef} collapsable={false} style={styles.exportPolaroidFrame}>
              <View style={styles.exportPolaroidPhotoWrap}>
                {imageSrc && <Image source={{ uri: imageSrc }} style={styles.image} contentFit="cover" />}
              </View>
              {!!message.content && <Text style={styles.exportPolaroidCaption}>{message.content}</Text>}
              <Text style={styles.exportPolaroidMeta}>{time}</Text>
            </View>
          </View>
        )}
        </>
      )}

      {/* Reaction chips, one per emoji. Mine get a gold border, a count
          appears when more than one person used the emoji, and tapping a
          chip toggles my own reaction with that emoji. */}
      {grouped.length > 0 && (
        <View style={[styles.reactionsRow, isMine ? styles.reactionsRowMine : styles.reactionsRowTheirs]}>
          {grouped.map(({ emoji, userIds }) => (
            <Pressable
              key={emoji}
              onPress={() => onToggleReaction?.(emoji)}
              accessibilityRole="button"
              accessibilityState={{ selected: userIds.includes(myUserId) }}
              accessibilityLabel={`${emoji} reaction, ${userIds.length}. ${userIds.includes(myUserId) ? 'Tap to remove yours' : 'Tap to add yours'}`}
              style={[styles.reactionChip, userIds.includes(myUserId) && styles.reactionChipMine]}>
              <Text style={styles.reactionEmoji}>{emoji}</Text>
              {userIds.length > 1 && <Text style={styles.reactionCount}>{userIds.length}</Text>}
            </Pressable>
          ))}
        </View>
      )}

      {/* Meta row for TEXT messages only (every other type draws its own
          time/retry inside its branch): retry link, "Sending…", or time */}
      {!isImage && !isGallery && !isSpot && !isLocation && !isVideo && !isVoice && !isDocument && (
        <View style={[styles.metaRow, isMine ? styles.metaRowMine : styles.metaRowTheirs]}>
          {message.failed ? (
            <Pressable onPress={onRetry} style={styles.retryRow} hitSlop={8} accessibilityRole="button" accessibilityLabel="Not sent. Tap to retry">
              <Ionicons name="alert-circle-outline" size={12} color={theme.color.ember} />
              <Text style={styles.retryText}>Failed — tap to retry</Text>
            </Pressable>
          ) : (
            <Text style={styles.time}>{message.pending ? 'Sending…' : time}</Text>
          )}
        </View>
      )}
    </View>
  );
}

// Styles use design tokens from constants/theme.ts. A few literal colours
// remain (shadows, translucent overlays, the film-reel blacks).
const styles = StyleSheet.create({
  // Row alignment (mine right, theirs left) and group sender label
  row: { marginVertical: 3, maxWidth: '78%' },
  senderLabel: { fontFamily: theme.font.mono, fontSize: theme.type.micro, color: theme.color.gold, marginBottom: 3, marginLeft: 4 },
  rowMine: { alignSelf: 'flex-end', alignItems: 'flex-end' },
  rowTheirs: { alignSelf: 'flex-start', alignItems: 'flex-start' },
  // Text bubble: gold for mine, dark surface for theirs, with a squared-off tail corner
  bubble: { borderRadius: theme.radius.md, paddingVertical: 9, paddingHorizontal: 14 },
  bubbleMine: { backgroundColor: theme.color.gold, borderBottomRightRadius: 4 },
  bubbleTheirs: { backgroundColor: theme.color.surface, borderWidth: 1, borderColor: theme.color.surface2, borderBottomLeftRadius: 4 },
  bubbleFailed: { opacity: 0.6 },
  // Single-image polaroid (visible, bubble-sized)
  polaroidFrame: { backgroundColor: theme.color.cream, padding: 8, paddingBottom: 12, borderRadius: theme.radius.sm, width: 190, shadowColor: theme.color.shadow, shadowOpacity: 0.3, shadowRadius: 8, shadowOffset: { width: 0, height: 4 }, elevation: 5 },
  polaroidPhotoWrap: { width: '100%', height: 174, borderRadius: theme.radius.xs, overflow: 'hidden', backgroundColor: theme.color.surface2 },
  image: { width: '100%', height: '100%' },
  imagePlaceholder: { alignItems: 'center', justifyContent: 'center' },
  uploadingOverlay: { ...StyleSheet.absoluteFillObject, backgroundColor: theme.color.scrimLight, alignItems: 'center', justifyContent: 'center' },
  polaroidCaption: { fontFamily: theme.font.displayItalic, fontSize: theme.type.small, color: theme.color.dusk, marginTop: 8, textAlign: 'center' },
  polaroidMeta: { fontFamily: theme.font.mono, fontSize: theme.type.micro, color: theme.color.polaroidMuted, textAlign: 'center', marginTop: 6 },
  polaroidRetryRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 4, marginTop: 6 },
  polaroidRetryText: { fontFamily: theme.font.mono, fontSize: theme.type.micro, color: theme.color.ember },
  // Gallery collage: overlapping, tilted mini polaroids
  galleryWrap: { paddingHorizontal: 10, paddingTop: 6, width: 210 },
  clusterRow: { flexDirection: 'row' },
  clusterRowOverlap: { marginTop: -18 },
  miniPolaroid: { backgroundColor: theme.color.cream, padding: 4, paddingBottom: 8, borderRadius: theme.radius.xs, shadowColor: theme.color.shadow, shadowOpacity: 0.3, shadowRadius: 4, shadowOffset: { width: 0, height: 2 }, elevation: 3 },
  miniPolaroidOverlap: { marginLeft: -16 },
  miniPhotoWrap: { width: 60, height: 60, borderRadius: theme.radius.xs, overflow: 'hidden', backgroundColor: theme.color.surface2 },
  // Gallery wrapper and its floating save button
  galleryOuter: { position: 'relative' },
  gallerySaveBtn: { position: 'absolute', top: -6, right: -6, width: 26, height: 26, borderRadius: theme.radius.pill, backgroundColor: theme.color.scrim, alignItems: 'center', justifyContent: 'center', zIndex: 1 },
  // Gallery grid: 2 x 100px cells per row with a 3px gap
  gridWrap: { width: 203 },
  gridGroup: { flexDirection: 'row', flexWrap: 'wrap', gap: 3, borderRadius: theme.radius.md, overflow: 'hidden' },
  gridCell: { width: 100, height: 100, backgroundColor: theme.color.surface2 },
  // Hidden high-resolution export renders (captured for saving, never seen)
  hiddenExportLayer: { position: 'absolute', top: -3000, left: 0, flexDirection: 'row', gap: 4 },
  exportPolaroidFrame: { backgroundColor: theme.color.cream, padding: 28, paddingBottom: 46, borderRadius: theme.radius.md, width: EXPORT_SINGLE_SIZE + 56 },
  exportPolaroidPhotoWrap: { width: EXPORT_SINGLE_SIZE, height: EXPORT_SINGLE_SIZE, borderRadius: theme.radius.sm, overflow: 'hidden', backgroundColor: theme.color.surface2 },
  exportPolaroidCaption: { fontFamily: theme.font.displayItalic, fontSize: theme.type.display, color: theme.color.dusk, marginTop: 20, textAlign: 'center' },
  exportPolaroidMeta: { fontFamily: theme.font.mono, fontSize: theme.type.title, color: theme.color.polaroidMuted, textAlign: 'center', marginTop: 10 },
  exportGalleryWrap: { padding: 32, backgroundColor: theme.color.dusk, borderRadius: theme.radius.lg },
  exportGridWrap: { padding: 12, backgroundColor: theme.color.dusk, borderRadius: theme.radius.lg },
  exportGridGroup: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, borderRadius: theme.radius.lg, overflow: 'hidden' },
  exportGridCell: { width: EXPORT_GRID_CELL_SIZE, height: EXPORT_GRID_CELL_SIZE, backgroundColor: theme.color.surface2 },
  exportClusterRow: { flexDirection: 'row' },
  exportClusterRowOverlap: { marginTop: -78 },
  exportMiniPolaroid: { backgroundColor: theme.color.cream, padding: 16, paddingBottom: 32, borderRadius: theme.radius.md, shadowColor: theme.color.shadow, shadowOpacity: 0.3, shadowRadius: 16, shadowOffset: { width: 0, height: 8 }, elevation: 8 },
  exportMiniPolaroidStandalone: { backgroundColor: theme.color.cream, padding: 16, paddingBottom: 32, borderRadius: theme.radius.md },
  exportMiniPolaroidOverlap: { marginLeft: -68 },
  exportMiniPhotoWrap: { width: EXPORT_MINI_SIZE, height: EXPORT_MINI_SIZE, borderRadius: theme.radius.tile, overflow: 'hidden', backgroundColor: theme.color.surface2 },
  exportGalleryCaption: { fontFamily: theme.font.displayItalic, fontSize: theme.type.h1, color: theme.color.cream, marginTop: 24, textAlign: 'center' },
  // Spot / location note bubble and time line
  spotCaptionBubble: { marginTop: 6, borderBottomRightRadius: theme.radius.md, borderBottomLeftRadius: theme.radius.md },
  spotTime: { marginTop: 4, paddingHorizontal: 4 },
  spotTimeMine: { textAlign: 'right' },
  // "+N" overlay, gallery caption and meta text
  galleryMoreOverlay: { ...StyleSheet.absoluteFillObject, backgroundColor: theme.color.scrim, alignItems: 'center', justifyContent: 'center' },
  galleryMoreText: { fontFamily: theme.font.body, fontSize: theme.type.small, color: theme.color.cream },
  galleryCaption: { fontFamily: theme.font.displayItalic, fontSize: theme.type.small, color: theme.color.cream, marginTop: 10, textAlign: 'center' },
  galleryMeta: { fontFamily: theme.font.mono, fontSize: theme.type.micro, color: theme.color.muted, textAlign: 'center', marginTop: 6 },
  // Video film-reel frame, sprocket holes, play button, duration badge
  videoReelFrame: { width: 200, borderRadius: theme.radius.sm, overflow: 'hidden', backgroundColor: theme.color.reelBlack, shadowColor: theme.color.shadow, shadowOpacity: 0.3, shadowRadius: 8, shadowOffset: { width: 0, height: 4 }, elevation: 5 },
  reelPerforationRow: { flexDirection: 'row', justifyContent: 'space-evenly', paddingVertical: 5, backgroundColor: theme.color.reelBlack },
  reelHole: { width: 6, height: 6, borderRadius: theme.radius.xs, backgroundColor: theme.color.surface2 },
  reelBody: { height: 174, alignItems: 'center', justifyContent: 'center' },
  reelPlayBtn: { width: 46, height: 46, borderRadius: theme.radius.pill, backgroundColor: theme.color.gold, alignItems: 'center', justifyContent: 'center', marginLeft: 4 },
  reelDurationBadge: { position: 'absolute', bottom: 8, right: 8, backgroundColor: theme.color.backdrop, borderRadius: theme.radius.tile, paddingVertical: 2, paddingHorizontal: 7 },
  reelDurationText: { fontFamily: theme.font.mono, fontSize: theme.type.micro, color: theme.color.cream },
  // Voice note cassette player and progress track
  voiceCassette: { flexDirection: 'row', alignItems: 'center', gap: 10, width: 210, backgroundColor: theme.color.mediaCasing, borderRadius: theme.radius.lg, paddingVertical: 10, paddingHorizontal: 12, shadowColor: theme.color.shadow, shadowOpacity: 0.25, shadowRadius: 6, shadowOffset: { width: 0, height: 3 }, elevation: 4 },
  voicePlayBtn: { width: 34, height: 34, borderRadius: theme.radius.pill, backgroundColor: theme.color.gold, alignItems: 'center', justifyContent: 'center' },
  voiceTrack: { flex: 1, height: 20, justifyContent: 'center' },
  voiceTrackLine: { position: 'absolute', left: 6, right: 6, height: 3, borderRadius: theme.radius.xs, backgroundColor: theme.color.surface2 },
  voiceTrackFill: { position: 'absolute', left: 6, height: 3, borderRadius: theme.radius.xs, backgroundColor: theme.color.gold },
  voiceReelDot: { position: 'absolute', left: 0, width: 10, height: 10, borderRadius: theme.radius.pill, backgroundColor: theme.color.surface2 },
  voiceReelDotRight: { left: undefined, right: 0 },
  voiceDuration: { fontFamily: theme.font.mono, fontSize: theme.type.micro, color: theme.color.muted },
  // Document card
  documentCard: { flexDirection: 'row', alignItems: 'center', gap: 10, width: 220, backgroundColor: theme.color.mediaCasing, borderRadius: theme.radius.sm, paddingVertical: 12, paddingHorizontal: 12 },
  documentIconWrap: { width: 34, height: 34, borderRadius: theme.radius.pill, backgroundColor: theme.color.gold, alignItems: 'center', justifyContent: 'center' },
  documentInfo: { flex: 1 },
  documentName: { fontFamily: theme.font.body, fontSize: theme.type.small, color: theme.color.cream },
  documentSize: { fontFamily: theme.font.mono, fontSize: theme.type.micro, color: theme.color.muted, marginTop: 2 },
  // Message text colours (dark on gold, cream on surface)
  text: { fontFamily: theme.font.bodyRegular, fontSize: theme.type.body, lineHeight: 19 },
  textMine: { color: theme.color.dusk },
  textTheirs: { color: theme.color.cream },
  // Quoted reply inside a text bubble
  replyQuote: { borderLeftWidth: 2, borderLeftColor: theme.color.surface2, paddingLeft: 8, marginBottom: 6 },
  replyQuoteMine: { borderLeftColor: theme.color.inkOnGoldFaint },
  replyQuoteName: { fontFamily: theme.font.body, fontSize: theme.type.micro, color: theme.color.gold },
  replyQuoteNameMine: { color: theme.color.dusk },
  replyQuoteText: { fontFamily: theme.font.bodyRegular, fontSize: theme.type.caption, color: theme.color.muted },
  replyQuoteTextMine: { color: theme.color.inkOnGold },
  // Reaction chips
  reactionsRow: { flexDirection: 'row', gap: 4, marginTop: 3 },
  reactionsRowMine: { justifyContent: 'flex-end' },
  reactionsRowTheirs: { justifyContent: 'flex-start' },
  reactionChip: { flexDirection: 'row', alignItems: 'center', gap: 3, backgroundColor: theme.color.surface, borderWidth: 1, borderColor: theme.color.surface2, borderRadius: theme.radius.tile, paddingVertical: 2, paddingHorizontal: 6 },
  reactionChipMine: { borderColor: theme.color.gold },
  reactionEmoji: { fontSize: theme.type.caption },
  reactionCount: { fontFamily: theme.font.mono, fontSize: theme.type.micro, color: theme.color.muted },
  // Time / Sending / retry row under text messages
  metaRow: { marginTop: 3, paddingHorizontal: 4 },
  metaRowMine: { alignItems: 'flex-end' },
  metaRowTheirs: { alignItems: 'flex-start' },
  time: { fontFamily: theme.font.mono, fontSize: theme.type.micro, color: theme.color.muted },
  retryRow: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  retryText: { fontFamily: theme.font.mono, fontSize: theme.type.micro, color: theme.color.ember },
});
