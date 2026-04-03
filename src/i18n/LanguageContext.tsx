import React, { createContext, useContext, useState, useEffect, ReactNode } from 'react';
import { initializeI18n, setLanguage, getCurrentLanguage, t as translate } from './index';

type LanguageContextType = {
  language: string;
  setAppLanguage: (lang: 'it' | 'en' | 'es') => Promise<void>;
  t: (key: string, options?: object) => string;
  isReady: boolean;
};

const LanguageContext = createContext<LanguageContextType | undefined>(undefined);

export function LanguageProvider({ children }: { children: ReactNode }) {
  const [language, setLanguageState] = useState<string>('it');
  const [isReady, setIsReady] = useState(false);

  useEffect(() => {
    initializeI18n().then(() => {
      setLanguageState(getCurrentLanguage());
      setIsReady(true);
    });
  }, []);

  const setAppLanguage = async (lang: 'it' | 'en' | 'es') => {
    await setLanguage(lang);
    setLanguageState(lang);
  };

  const t = (key: string, options?: object): string => {
    return translate(key, options);
  };

  return (
    <LanguageContext.Provider value={{ language, setAppLanguage, t, isReady }}>
      {children}
    </LanguageContext.Provider>
  );
}

export function useLanguage() {
  const context = useContext(LanguageContext);
  if (!context) {
    throw new Error('useLanguage must be used within a LanguageProvider');
  }
  return context;
}