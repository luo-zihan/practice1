import type { components } from './tokens/components';
import type { dataColors } from './tokens/dataColors';
import type { icons } from './tokens/icons';
import type { layout } from './tokens/layout';
import type { motion } from './tokens/motion';
import type { radius } from './tokens/radius';
import type { spacing } from './tokens/spacing';
import type { typography } from './tokens/typography';
import type { lightColors } from './semantic/lightColors';

/**
 * The semantic color key set, derived from lightColors.ts. Widened to `string` per key
 * (rather than the literal hex union) so darkColors.ts can assign its own hex values while
 * still being required to have exactly the same keys — key-shape parity is also checked at
 * runtime by a test.
 */
export type SemanticColors = { readonly [Key in keyof typeof lightColors]: string };

export interface AppTheme {
  readonly colors: SemanticColors;
  readonly spacing: typeof spacing;
  readonly radius: typeof radius;
  readonly typography: typeof typography;
  readonly layout: typeof layout;
  readonly components: typeof components;
  readonly icons: typeof icons;
  readonly dataColors: typeof dataColors;
  readonly motion: typeof motion;
}

/** User-selected appearance preference. `system` follows the OS; never treat null/undefined as a fourth mode. */
export type ThemeMode = 'system' | 'light' | 'dark';

/** What actually renders once `system` has been resolved against the current OS scheme. */
export type ResolvedThemeMode = 'light' | 'dark';

export interface ThemeContextValue {
  readonly theme: AppTheme;
  readonly themeMode: ThemeMode;
  readonly resolvedMode: ResolvedThemeMode;
  readonly setThemeMode: (mode: ThemeMode) => void;
}
