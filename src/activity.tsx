import React, { createContext, ReactNode, useCallback, useContext, useEffect, useState } from 'react';
import { AppState } from 'react-native';
import { usePathname } from 'expo-router';
import { useAuth } from './auth';
import { api } from './api';

export type OfferItem = {
  id: string; listing_id: string; chat_id: string; amount: number; listing_price: number; status: string;
  created_at: string; expires_at: string; received: boolean; listing_title: string; listing_image?: string | null;
  pickup?: boolean; shipping?: boolean; shipping_price?: number;
  other_name: string; can_answer: boolean; can_withdraw: boolean; can_pay: boolean;
};

type Activity = { offers: OfferItem[]; unreadChats: number; refresh: () => Promise<void> };
type State = { userId?: string; offers: OfferItem[]; unreadChats: number };

const EMPTY: State = { offers: [], unreadChats: 0 };
const ActivityContext = createContext<Activity>({ offers: [], unreadChats: 0, refresh: async () => {} });

/** Offers and unread chats of the logged-in user, shared by the tab bar, Home and the Offers page. */
export function ActivityProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const userId = user?.id;
  const pathname = usePathname();
  const [state, setState] = useState<State>(EMPTY);

  const refresh = useCallback(async () => {
    if (!userId) return;
    try {
      const [chats, offers] = await Promise.all([api.getChats(), api.getOffers()]);
      setState({ userId, offers, unreadChats: chats.filter((c: { unread?: boolean }) => c.unread).length });
    } catch {
      // keep what we already have
    }
  }, [userId]);

  // On every change of page, so the numbers go away once the user has seen the news
  useEffect(() => { refresh(); }, [refresh, pathname]);

  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => { if (s === 'active') refresh(); });
    return () => sub.remove();
  }, [refresh]);

  // Never show one account's activity to another
  const { offers, unreadChats } = userId && state.userId === userId ? state : EMPTY;
  return <ActivityContext.Provider value={{ offers, unreadChats, refresh }}>{children}</ActivityContext.Provider>;
}

export const useActivity = () => useContext(ActivityContext);

/** Offers waiting for this user: to answer (seller) or to pay (buyer). */
export const needsAction = (offer: OfferItem) => offer.can_answer || offer.can_pay;
