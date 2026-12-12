/**
 * ReportSheet: the "why are you reporting this?" sheet, for anything that can
 * be reported (people, groups, spots, comments, messages, AI suggestions).
 *
 * Set `target` to open it and null to close it. Picking a reason sends the
 * report through the report_content RPC, which checks the reporter can see
 * the target and keeps a copy of it
 * (supabase/migrations/20260953000000_report_content.sql).
 */
import { Alert } from 'react-native';
import { supabase } from '@/lib/supabase';
import { ActionSheet } from '@/components/ActionSheet';
import { useToast } from '@/context/ToastProvider';
import { friendlyError } from '@/lib/friendlyError';

type ContentType = 'user' | 'conversation' | 'spot' | 'comment' | 'message';
type AiType = 'ai_trail' | 'ai_caption';

/** AI suggestions aren't stored anywhere, so their text is sent along instead of an id. */
export type ReportTarget = { type: ContentType; id: string } | { type: AiType; text: string };

type Reason = { key: string; label: string };

const OTHER: Reason = { key: 'other', label: 'Something else' };
const PEOPLE_REASONS: Reason[] = [
  { key: 'spam', label: 'Spam' },
  { key: 'harassment', label: 'Harassment or hate' },
  { key: 'inappropriate_content', label: 'Inappropriate content' },
  OTHER,
];
const SPOT_REASONS: Reason[] = [
  { key: 'spam', label: 'Spam or not a real spot' },
  { key: 'inappropriate_content', label: 'Inappropriate content' },
  { key: 'not_their_photo', label: 'Not their photo' },
  { key: 'unsafe_or_private', label: 'Unsafe or private place' },
  OTHER,
];
const AI_REASONS: Reason[] = [
  { key: 'inappropriate_content', label: 'Offensive or harmful' },
  { key: 'inaccurate', label: 'Wrong or misleading' },
  OTHER,
];

const SHEETS: Record<ContentType | AiType, { title: string; reasons: Reason[] }> = {
  user: { title: 'Report this person?', reasons: PEOPLE_REASONS },
  conversation: { title: 'Report this group?', reasons: PEOPLE_REASONS },
  comment: { title: 'Report this comment?', reasons: PEOPLE_REASONS },
  message: { title: 'Report this message?', reasons: PEOPLE_REASONS },
  spot: { title: 'Report this spot?', reasons: SPOT_REASONS },
  ai_trail: { title: "What's wrong with this trail?", reasons: AI_REASONS },
  ai_caption: { title: "What's wrong with this suggestion?", reasons: AI_REASONS },
};

type Props = {
  target: ReportTarget | null;
  onClose: () => void;
  /** Set on `presentation: 'modal'` screens, where iOS draws over the toast. */
  useAlert?: boolean;
};

export function ReportSheet({ target, onClose, useAlert = false }: Props) {
  const toast = useToast();
  const sheet = target ? SHEETS[target.type] : null;

  async function submit(to: ReportTarget, reason: string) {
    const { error } = await supabase.rpc('report_content', {
      p_target_type: to.type,
      p_target_id: 'id' in to ? to.id : null,
      p_reason: reason,
      p_details: 'text' in to ? to.text.slice(0, 1000) : null,
    });
    const message = error ? friendlyError(error, "Couldn't send the report. Try again.") : "Thanks. We'll review this.";
    if (useAlert) Alert.alert(error ? 'Report not sent' : 'Report sent', message);
    else if (error) toast.error(message);
    else toast.success(message);
  }

  return (
    <ActionSheet
      visible={!!target}
      onClose={onClose}
      title={sheet?.title}
      options={target && sheet ? sheet.reasons.map((r) => ({ ...r, onPress: () => submit(target, r.key) })) : []}
    />
  );
}
