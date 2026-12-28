import { createContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { Appearance, type ColorSchemeName } from 'react-native';
import { darkTheme } from './darkTheme';
import { lightTheme } from './lightTheme';
import { resolveThemeMode } from './resolveThemeMode';
import type { ThemeContextValue, ThemeMode } from './types';

export const ThemeContext = createContext<ThemeContextValue | null>(null);

interface ThemeProviderProps {
  children: ReactNode;
  /** Lets a future Settings feature seed a persisted preference without rewriting this provider. */
  initialThemeMode?: ThemeMode;
}

export function ThemeProvider({ children, initialThemeMode = 'system' }: ThemeProviderProps) {
  const [themeMode, setThemeMode] = useState<ThemeMode>(initialThemeMode);
  const [systemScheme, setSystemScheme] = useState<ColorSchemeName | null | undefined>(() =>
    Appearance.getColorScheme(),
  );

  useEffect(() => {
    const subscription = Appearance.addChangeListener(({ colorScheme }) => {
      setSystemScheme(colorScheme);
    });
    return () => subscription.remove();
  }, []);

  const resolvedMode = useMemo(
    () => resolveThemeMode(themeMode, systemScheme),
    [themeMode, systemScheme],
  );

  const theme = resolvedMode === 'dark' ? darkTheme : lightTheme;

  const value = useMemo<ThemeContextValue>(
    () => ({ theme, themeMode, resolvedMode, setThemeMode }),
    [theme, themeMode, resolvedMode],
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}
