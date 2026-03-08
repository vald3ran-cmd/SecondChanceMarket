import React, { createContext, useContext, useState, useEffect, ReactNode } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { api } from './api';

type User = {
  id: string;
  name: string;
  email: string;
  latitude: number;
  longitude: number;
  neighborhood: string;
  regione: string;
  provincia: string;
  role?: string;
  avatar?: string;
  email_verified?: boolean;
  rating_avg?: number;
  rating_count?: number;
};

type AuthContextType = {
  user: User | null;
  token: string | null;
  loading: boolean;
  login: (email: string, password: string) => Promise<void>;
  register: (name: string, email: string, password: string, regione?: string, provincia?: string, acceptedPrivacy?: boolean, acceptedRules?: boolean) => Promise<void>;
  logout: () => Promise<void>;
  refreshUser: () => Promise<void>;
};

const AuthContext = createContext<AuthContextType>({} as AuthContextType);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    loadSession();
  }, []);

  async function loadSession() {
    try {
      const storedToken = await AsyncStorage.getItem('token');
      if (storedToken) {
        setToken(storedToken);
        const me = await api.getMe();
        setUser(me);
      }
    } catch {
      await AsyncStorage.removeItem('token');
    } finally {
      setLoading(false);
    }
  }

  async function login(email: string, password: string) {
    const res = await api.login({ email, password });
    await AsyncStorage.setItem('token', res.token);
    setToken(res.token);
    setUser(res.user);
  }

  async function register(name: string, email: string, password: string, regione?: string, provincia?: string, acceptedPrivacy?: boolean, acceptedRules?: boolean) {
    const res = await api.register({
      name, email, password,
      regione: regione || '', provincia: provincia || '',
      accepted_privacy: acceptedPrivacy || false,
      accepted_rules: acceptedRules || false,
    });
    await AsyncStorage.setItem('token', res.token);
    setToken(res.token);
    setUser(res.user);
  }

  async function logout() {
    await AsyncStorage.removeItem('token');
    setToken(null);
    setUser(null);
  }

  async function refreshUser() {
    try {
      const me = await api.getMe();
      setUser(me);
    } catch {}
  }

  return (
    <AuthContext.Provider value={{ user, token, loading, login, register, logout, refreshUser }}>
      {children}
    </AuthContext.Provider>
  );
}

export const useAuth = () => useContext(AuthContext);
