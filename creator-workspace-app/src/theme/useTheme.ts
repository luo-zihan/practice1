import { useContext } from 'react';
import { ThemeContext } from './ThemeProvider';
import type { ThemeContextValue } from './types';

/** Must be called within a <ThemeProvider>; throws a clear, actionable error otherwise. */
export function useTheme(): ThemeContextValue {
  const context = useContext(ThemeContext);
  if (!context) {
    throw new Error(
      'useTheme() must be used within a <ThemeProvider>. Wrap your app with <ThemeProvider>.',
    );
  }
  return context;
}
