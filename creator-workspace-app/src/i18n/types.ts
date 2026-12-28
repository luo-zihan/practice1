/** V1 supported languages. Standard BCP-47-ish tags only — no 'zh', 'cn', 'tw', 'english', etc. */
export type AppLanguage = 'zh-TW' | 'zh-CN' | 'en';

/** User-selected language preference. `system` follows the OS locale. */
export type LanguageMode = 'system' | AppLanguage;

/** What actually renders once `system` has been resolved against the current OS locale. */
export type ResolvedLanguage = AppLanguage;

export interface I18nContextValue {
  readonly languageMode: LanguageMode;
  readonly resolvedLanguage: ResolvedLanguage;
  readonly setLanguageMode: (mode: LanguageMode) => void;
}
