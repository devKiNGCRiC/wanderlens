/**
 * lib/chatA11y.ts: what a screen reader says for one chat message.
 *
 * A bubble is a stack of small views (polaroid frames, reel holes, waveform
 * bars), which a screen reader would otherwise read as fragments or not at
 * all. This builds one sentence per message: who, what, when, and whether it
 * is still sending or failed, e.g.
 *   "You, voice message, 0:12. 14:05."
 *   "Riya: Where are you shooting next? 14:06. Not sent."
 */
export type DescribableMessage = {
  content: string | null;
  message_type?: 'text' | 'image' | 'gallery' | 'spot' | 'location' | 'video' | 'voice' | 'document';
  pending?: boolean;
  failed?: boolean;
  video_duration_seconds?: number | null;
  voice_duration_seconds?: number | null;
  file_name?: string | null;
  attachments?: unknown[];
  shared_spot_title?: string | null;
  location_label?: string | null;
  reply_to_sender_name?: string | null;
};

/** 75 → "1:15". */
export function formatDuration(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

function what(m: DescribableMessage): string {
  const text = m.content?.trim();
  const caption = text ? `, "${text}"` : '';
  switch (m.message_type) {
    case 'image': return `photo${caption}`;
    case 'gallery': return `${m.attachments?.length ?? 0} photos${caption}`;
    case 'video': return `video${m.video_duration_seconds ? `, ${formatDuration(m.video_duration_seconds)}` : ''}${caption}`;
    case 'voice': return `voice message${m.voice_duration_seconds ? `, ${formatDuration(m.voice_duration_seconds)}` : ''}`;
    case 'document': return `file${m.file_name ? `, ${m.file_name}` : ''}`;
    case 'spot': return `shared spot${m.shared_spot_title ? `, ${m.shared_spot_title}` : ''}`;
    case 'location': return `location${m.location_label ? `, ${m.location_label}` : ''}`;
    default: return text ?? '';
  }
}

export function describeMessage(m: DescribableMessage, opts: { isMine: boolean; senderLabel?: string | null; time: string }): string {
  const who = opts.isMine ? 'You' : opts.senderLabel || 'Them';
  const isText = !m.message_type || m.message_type === 'text';
  const reply = m.reply_to_sender_name ? ` replying to ${m.reply_to_sender_name}` : '';
  const body = isText ? `${who}${reply}: ${what(m)}` : `${who}${reply}, ${what(m)}`;
  const status = m.failed ? ' Not sent.' : m.pending ? ' Sending.' : '';
  return `${body}. ${opts.time}.${status}`;
}
