import { useCallback, useEffect, useState } from 'react';
import { AppState } from 'react-native';
import { usePathname } from 'expo-router';
import { useAuth } from './auth';
import { api } from './api';

/** Number of chats with something new, for the badge on the Chat tab. */
export function useUnreadChats(): number {
  const { user } = useAuth();
  const userId = user?.id;
  const pathname = usePathname();
  const [state, setState] = useState<{ userId?: string; count: number }>({ count: 0 });

  const refresh = useCallback(async () => {
    if (!userId) return;
    try {
      const chats = await api.getChats();
      setState({ userId, count: chats.filter((c: { unread?: boolean }) => c.unread).length });
    } catch {
      // keep the last known number
    }
  }, [userId]);

  // On every change of page, so the badge goes away after reading the chat
  useEffect(() => { refresh(); }, [refresh, pathname]);

  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => { if (s === 'active') refresh(); });
    return () => sub.remove();
  }, [refresh]);

  return userId && state.userId === userId ? state.count : 0;
}
