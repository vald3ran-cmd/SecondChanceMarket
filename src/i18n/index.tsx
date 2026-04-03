import { getLocales } from 'expo-localization';
import { I18n } from 'i18n-js';
import AsyncStorage from '@react-native-async-storage/async-storage';

import it from './translations/it.json';
import en from './translations/en.json';
import es from './translations/es.json';

const i18n = new I18n({
  it,
  en,
  es,
});

const deviceLocale = getLocales()[0]?.languageCode || 'it';

i18n.defaultLocale = 'it';
i18n.enableFallback = true;

export async function initializeI18n() {
  try {
    const storedLocale = await AsyncStorage.getItem('app_language');
    if (storedLocale && ['it', 'en', 'es'].includes(storedLocale)) {
      i18n.locale = storedLocale;
    } else if (['it', 'en', 'es'].includes(deviceLocale)) {
      i18n.locale = deviceLocale;
    } else {
      i18n.locale = 'it';
    }
  } catch {
    i18n.locale = 'it';
  }
}

export async function setLanguage(locale: 'it' | 'en' | 'es') {
  i18n.locale = locale;
  await AsyncStorage.setItem('app_language', locale);
}

export function getCurrentLanguage(): string {
  return i18n.locale;
}

export function t(key: string, options?: object): string {
  return i18n.t(key, options);
}

export { i18n };
export default i18n;