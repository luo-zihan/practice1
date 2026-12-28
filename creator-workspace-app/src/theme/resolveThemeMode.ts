import type { ColorSchemeName } from 'react-native';
import type { ResolvedThemeMode, ThemeMode } from './types';

/**
 * `system` resolves against the OS scheme; anything other than exactly `'dark'` (including
 * `'unspecified'`, `null`, or `undefined`) resolves to `'light'` — there is no fourth mode.
 *
 * Kept in its own file (type-only `react-native` import, no value import) so pure unit tests
 * can exercise it without pulling in ThemeProvider.tsx's real `Appearance` import — Vitest's
 * Node/Rolldown pipeline cannot parse react-native's Flow-syntax source.
 */
export function resolveThemeMode(
  mode: ThemeMode,
  systemScheme: ColorSchemeName | null | undefined,
): ResolvedThemeMode {
  if (mode === 'light') return 'light';
  if (mode === 'dark') return 'dark';
  return systemScheme === 'dark' ? 'dark' : 'light';
}
