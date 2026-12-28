import { useContext } from 'react';
import { I18nContext } from './I18nProvider';
import type { I18nContextValue } from './types';

/** Must be called within an <I18nProvider>; throws a clear, actionable error otherwise. */
export function useAppLanguage(): I18nContextValue {
  const context = useContext(I18nContext);
  if (!context) {
    throw new Error(
      'useAppLanguage() must be used within an <I18nProvider>. Wrap your app with <I18nProvider>.',
    );
  }
  return context;
}
