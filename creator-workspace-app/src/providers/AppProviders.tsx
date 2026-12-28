import type { ReactNode } from 'react';
import { StatusBar } from 'expo-status-bar';
import { I18nProvider } from '@/i18n/I18nProvider';
import type { LanguageMode } from '@/i18n/types';
import { ThemeProvider } from '@/theme/ThemeProvider';
import { useTheme } from '@/theme/useTheme';
import type { ThemeMode } from '@/theme/types';
import { AppInitializationProvider } from './AppInitializationProvider';
import type { StartupInitializer } from './startup/startupInitializer';

interface AppProvidersProps {
  children: ReactNode;
  initialThemeMode?: ThemeMode;
  initialLanguageMode?: LanguageMode;
  /** Test-only DI seam, passed straight through to AppInitializationProvider — see its doc comment. */
  initializer?: StartupInitializer;
}

/**
 * Single place to compose app-wide providers. Theme and I18n mount first (order between them has
 * no logical dependency, just fixed for predictable nesting) so they can render `StartupScreen`
 * during app initialization; `AppInitializationProvider` gates everything below it (Database →
 * Application composition → the Router `children`) behind READY — see
 * ARCHITECTURE.md "App Initialization & Composition Root" and src/providers/README.md.
 * Don't add QueryClientProvider / AuthProvider / SubscriptionProvider ahead of the milestone
 * that needs them.
 */
export function AppProviders({
  children,
  initialThemeMode,
  initialLanguageMode,
  initializer,
}: AppProvidersProps) {
  return (
    <ThemeProvider {...(initialThemeMode ? { initialThemeMode } : {})}>
      <I18nProvider {...(initialLanguageMode ? { initialLanguageMode } : {})}>
        <ThemedStatusBar />
        <AppInitializationProvider {...(initializer ? { initializer } : {})}>
          {children}
        </AppInitializationProvider>
      </I18nProvider>
    </ThemeProvider>
  );
}

function ThemedStatusBar() {
  const { resolvedMode } = useTheme();
  return <StatusBar style={resolvedMode === 'dark' ? 'light' : 'dark'} />;
}
