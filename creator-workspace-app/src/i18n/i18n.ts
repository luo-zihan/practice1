import i18next from 'i18next';
import { initReactI18next } from 'react-i18next';
import en from './locales/en';
import zhCN from './locales/zh-CN';
import zhTW from './locales/zh-TW';

export const defaultNS = 'translation' as const;

export const resources = {
  'zh-TW': { translation: zhTW },
  'zh-CN': { translation: zhCN },
  en: { translation: en },
} as const;

if (!i18next.isInitialized) {
  void i18next.use(initReactI18next).init({
    resources,
    lng: 'zh-TW',
    fallbackLng: 'zh-TW',
    defaultNS,
    interpolation: {
      // React already escapes rendered text; this app never renders translated HTML.
      escapeValue: false,
    },
    returnNull: false,
  });
}

export { i18next };
