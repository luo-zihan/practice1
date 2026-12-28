import { createContext, useContext } from 'react';
import { STRINGS } from './strings';
import type { Language } from '../types';

export function translate(lang: Language, key: string, params?: Record<string, string | number>): string {
  const entry = STRINGS[key];
  let text = entry ? entry[lang] : key;
  if (params) {
    Object.entries(params).forEach(([k, v]) => {
      text = text.replace(`{${k}}`, String(v));
    });
  }
  return text;
}

export interface I18nContextValue {
  lang: Language;
  t: (key: string, params?: Record<string, string | number>) => string;
}

export const I18nContext = createContext<I18nContextValue>({
  lang: 'zh-TW',
  t: (key) => key,
});

export function useI18n() {
  return useContext(I18nContext);
}
