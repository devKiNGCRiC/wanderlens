/**
 * useConnection(otherId): the viewer's connection with one person, plus the
 * actions on it (connect, cancel, accept, message).
 *
 * Used where a person appears outside the Connect tab, e.g. the creator card
 * on Spot detail, so "meet the person behind this spot" is one tap away.
 * Writes are plain `connections` table calls (RLS decides what's allowed),
 * the same as the Connect tab and public profile.
 *
 * useOpenChat() is the message half on its own: it opens (or creates) the
 * direct conversation and navigates to it.
 */
import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'expo-router';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/context/AuthProvider';
import { useToast } from '@/context/ToastProvider';
import { friendlyError } from '@/lib/friendlyError';

export type ConnectionState = 'loading' | 'self' | 'none' | 'outgoing' | 'incoming' | 'connected';

/** Opens a 1:1 chat with someone (existing or new). Returns a function and its busy flag. */
export function useOpenChat() {
  const router = useRouter();
  const toast = useToast();
  const [opening, setOpening] = useState(false);
  const open = useCallback(async (otherId: string) => {
    if (opening) return;
    setOpening(true);
    const { data, error } = await supabase.rpc('get_or_create_direct_conversation', { other_user_id: otherId });
    setOpening(false);
    if (error || !data) {
      toast.error(friendlyError(error, "Couldn't open the chat. Try again."));
      return;
    }
    router.push({ pathname: '/chat/[id]', params: { id: data as string } });
  }, [opening, router, toast]);
  return { openChat: open, opening };
}

export function useConnection(otherId: string | null | undefined) {
  const { session } = useAuth();
  const toast = useToast();
  const { openChat, opening } = useOpenChat();
  const [state, setState] = useState<ConnectionState>('loading');
  const [connectionId, setConnectionId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const me = session?.user.id ?? null;

  useEffect(() => {
    if (!otherId || !me) return;
    if (otherId === me) { setState('self'); return; }
    let cancelled = false;
    type ConnRow = { id: string; status: string; is_requester: boolean };
    (async () => {
      const { data } = await (supabase.rpc('get_connection_status', { other_id: otherId }).maybeSingle() as unknown as Promise<{ data: ConnRow | null }>);
      if (cancelled) return;
      setConnectionId(data?.id ?? null);
      if (!data) setState('none');
      else if (data.status === 'accepted') setState('connected');
      else setState(data.is_requester ? 'outgoing' : 'incoming');
    })();
    return () => { cancelled = true; };
  }, [otherId, me]);

  const connect = useCallback(async () => {
    if (!me || !otherId) return;
    setBusy(true);
    const { data, error } = await supabase.from('connections').insert({ requester_id: me, recipient_id: otherId }).select('id').single();
    setBusy(false);
    if (error || !data) { toast.error(friendlyError(error, "Couldn't send the request. Try again.")); return; }
    setConnectionId(data.id);
    setState('outgoing');
    toast.success('Request sent.');
  }, [me, otherId, toast]);

  const cancel = useCallback(async () => {
    if (!connectionId) return;
    setBusy(true);
    const { error } = await supabase.from('connections').delete().eq('id', connectionId);
    setBusy(false);
    if (error) { toast.error(friendlyError(error, "Couldn't cancel the request. Try again.")); return; }
    setConnectionId(null);
    setState('none');
  }, [connectionId, toast]);

  const accept = useCallback(async () => {
    if (!connectionId) return;
    setBusy(true);
    const { error } = await supabase.from('connections').update({ status: 'accepted' }).eq('id', connectionId);
    setBusy(false);
    if (error) { toast.error(friendlyError(error, "Couldn't accept the request. Try again.")); return; }
    setState('connected');
    toast.success("You're connected.");
  }, [connectionId, toast]);

  const message = useCallback(() => { if (otherId) openChat(otherId); }, [otherId, openChat]);

  return { state, busy, opening, connect, cancel, accept, message };
}
