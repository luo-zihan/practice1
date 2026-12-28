import type { AppLanguage, LanguageMode, ResolvedLanguage } from './types';

/**
 * Minimal shape of a system locale, independent of `expo-localization`'s own `Locale` type
 * (which is a superset — `expo-localization`'s `Locale` objects satisfy this structurally).
 * Kept dependency-free (no expo-localization / react-native import) so this pure function can
 * be unit-tested directly: expo-localization transitively imports react-native as a *value*,
 * and Vitest's Node/Rolldown pipeline cannot parse react-native's Flow-syntax source (same
 * issue documented for src/theme/resolveThemeMode.ts in P4.5).
 */
export interface SystemLocaleInfo {
  languageCode: string | null;
  languageScriptCode: string | null;
  regionCode: string | null;
}

const TRADITIONAL_REGIONS = new Set(['TW', 'HK', 'MO']);
const SIMPLIFIED_REGIONS = new Set(['CN', 'SG']);

/**
 * Maps a system locale to one of the three supported AppLanguages. Never returns anything
 * beyond zh-TW / zh-CN / en — there is no fourth language.
 *
 * Fallback policy (documented per P4.6 instructions, section 二):
 * - Non-Chinese or entirely missing/unparseable locale data → `en` per the explicit
 *   "其他 → en" rule, EXCEPT when there is no locale data at all, in which case this product
 *   defaults to `zh-TW`: 創作者工作台 is a Traditional-Chinese-first product (Taiwan-based
 *   studio), so a system that cannot report *any* locale is more likely to be misreporting a
 *   Chinese-speaking device than to genuinely be English. This is a product judgment call,
 *   not a technical requirement.
 * - A `zh` locale with no `Hant`/`Hans` script and no TW/HK/MO/CN/SG region (i.e. genuinely
 *   ambiguous "just zh") also falls back to `zh-TW` for the same reason.
 */
export function resolveAppLanguageFromSystemLocale(
  locale: SystemLocaleInfo | null | undefined,
): AppLanguage {
  if (!locale || !locale.languageCode) return 'zh-TW';

  if (locale.languageCode !== 'zh') return 'en';

  if (locale.languageScriptCode === 'Hant') return 'zh-TW';
  if (locale.languageScriptCode === 'Hans') return 'zh-CN';

  if (locale.regionCode && TRADITIONAL_REGIONS.has(locale.regionCode)) return 'zh-TW';
  if (locale.regionCode && SIMPLIFIED_REGIONS.has(locale.regionCode)) return 'zh-CN';

  return 'zh-TW';
}

export function resolveLanguageMode(
  mode: LanguageMode,
  systemLocale: SystemLocaleInfo | null | undefined,
): ResolvedLanguage {
  if (mode !== 'system') return mode;
  return resolveAppLanguageFromSystemLocale(systemLocale);
}
