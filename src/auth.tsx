import React, { createContext, useContext, useState, useEffect, ReactNode } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { api } from './api';
import { registerForPushNotifications, getSavedPushToken } from './notifications';

// Tell the backend which phone to notify (no-op on simulators or without permission).
async function syncPushToken() {
  try {
    const token = await registerForPushNotifications();
    if (token) await api.registerPushToken(token);
  } catch (e) {
    console.log('Push token not registered:', e);
  }
}

type User = {
  id: string;
  name: string;
  email: string;
  latitude: number;
  longitude: number;
  neighborhood: string;
  paese?: string;
  citta?: string;
  regione?: string;
  provincia?: string;
  role?: string;
  avatar?: string;
  email_verified?: boolean;
  needs_email_confirmation?: boolean;
  rating_avg?: number;
  rating_count?: number;
  payouts_ready?: boolean;
};

type AuthContextType = {
  user: User | null;
  token: string | null;
  loading: boolean;
  isGuest: boolean;
  login: (email: string, password: string) => Promise<void>;
  register: (data: {
    name: string;
    email: string;
    password: string;
    paese?: string;
    citta?: string;
    latitude?: number;
    longitude?: number;
    acceptedPrivacy: boolean;
    acceptedRules: boolean;
  }) => Promise<void>;
  logout: () => Promise<void>;
  refreshUser: () => Promise<void>;
  setGuestMode: (value: boolean) => void;
};

const AuthContext = createContext<AuthContextType>({} as AuthContextType);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [isGuest, setIsGuest] = useState(false);

  useEffect(() => {
    loadSession();
  }, []);

  // Keep a copy of the profile for the next start (without the photo, which can be large).
  useEffect(() => {
    if (user) AsyncStorage.setItem('user', JSON.stringify({ ...user, avatar: undefined })).catch(() => {});
  }, [user]);

  async function loadSession() {
    let storedToken: string | null = null;
    try {
      storedToken = await AsyncStorage.getItem('token');
      const guestMode = await AsyncStorage.getItem('guestMode');
      
      if (guestMode === 'true') {
        setIsGuest(true);
      }
      
      if (storedToken) {
        setToken(storedToken);
        setIsGuest(false);
        // Open at once with the profile saved on the phone, then refresh it: the server may be waking up.
        const saved = await AsyncStorage.getItem('user');
        if (saved) {
          setUser(JSON.parse(saved));
          setLoading(false);
        }
        const me = await api.getMe();
        if ((await AsyncStorage.getItem('token')) !== storedToken) return;  // logged out or changed account meanwhile
        setUser(me);
        syncPushToken();
      }
    } catch (e: any) {
      // Only a refused token ends the session: a slow server or no network must not log the user out.
      if (e?.status === 401 && (await AsyncStorage.getItem('token')) === storedToken) {
        await AsyncStorage.multiRemove(['token', 'user']);
        setToken(null);
        setUser(null);
      }
    } finally {
      setLoading(false);
    }
  }

  async function login(email: string, password: string) {
    const res = await api.login({ email, password });
    await AsyncStorage.setItem('token', res.token);
    await AsyncStorage.removeItem('guestMode');
    setToken(res.token);
    setUser(await api.getMe().catch(() => res.user));  // full profile (e.g. payouts_ready)
    setIsGuest(false);
    syncPushToken();
  }

  async function register(data: {
    name: string;
    email: string;
    password: string;
    paese?: string;
    citta?: string;
    latitude?: number;
    longitude?: number;
    acceptedPrivacy: boolean;
    acceptedRules: boolean;
  }) {
    const res = await api.register({
      name: data.name,
      email: data.email,
      password: data.password,
      paese: data.paese || '',
      citta: data.citta || '',
      latitude: data.latitude,
      longitude: data.longitude,
      accepted_privacy: data.acceptedPrivacy,
      accepted_rules: data.acceptedRules,
    });
    await AsyncStorage.setItem('token', res.token);
    await AsyncStorage.removeItem('guestMode');
    setToken(res.token);
    setUser(await api.getMe().catch(() => res.user));
    setIsGuest(false);
    syncPushToken();
  }

  async function logout() {
    // This phone stops receiving the notifications of this account.
    const pushToken = await getSavedPushToken();
    if (pushToken) await api.removePushToken(pushToken).catch(() => {});
    await AsyncStorage.multiRemove(['token', 'user', 'guestMode']);
    setToken(null);
    setUser(null);
    setIsGuest(false);
  }async function refreshUser() {
    try {
      const me = await api.getMe();
      setUser(me);
    } catch {}
  }

  async function setGuestMode(value: boolean) {
    setIsGuest(value);
    if (value) {
      await AsyncStorage.setItem('guestMode', 'true');
    } else {
      await AsyncStorage.removeItem('guestMode');
    }
  }

  return (
    <AuthContext.Provider value={{ user, token, loading, isGuest, login, register, logout, refreshUser, setGuestMode }}>
      {children}
    </AuthContext.Provider>
  );
}

export const useAuth = () => useContext(AuthContext);