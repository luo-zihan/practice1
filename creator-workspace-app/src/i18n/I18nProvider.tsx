import { createContext, useEffect, useState, type ReactNode } from 'react';
import { useLocales } from 'expo-localization';
import { i18next } from './i18n';
import { resolveLanguageMode } from './resolveAppLanguage';
import type { I18nContextValue, LanguageMode } from './types';

export const I18nContext = createContext<I18nContextValue | null>(null);

interface I18nProviderProps {
  children: ReactNode;
  /** Lets a future Settings feature seed a persisted preference without rewriting this provider. */
  initialLanguageMode?: LanguageMode;
}

export function I18nProvider({ children, initialLanguageMode = 'system' }: I18nProviderProps) {
  const [languageMode, setLanguageMode] = useState<LanguageMode>(initialLanguageMode);
  const [primaryLocale] = useLocales();

  const resolvedLanguage = resolveLanguageMode(languageMode, primaryLocale);

  useEffect(() => {
    if (i18next.language !== resolvedLanguage) {
      void i18next.changeLanguage(resolvedLanguage);
    }
  }, [resolvedLanguage]);

  const value: I18nContextValue = { languageMode, resolvedLanguage, setLanguageMode };

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}
