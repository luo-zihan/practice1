import 'i18next';
import type zhTW from './locales/zh-TW';

/**
 * zh-TW is the canonical key shape (per P4.6 instructions). This governs which key strings
 * `t()` accepts — a typo like `t('common.appNmae')` is a compile error. It intentionally does
 * NOT try to also type-check zh-CN.ts / en.ts structurally against this shape, because en's
 * `common.itemCount_one`/`_other` plural split makes a strict match impossible without either
 * losing real English pluralization or inventing a parallel non-canonical shape. Locale
 * key-parity (base keys match across all three locales) is instead verified at runtime by
 * tests/unit/i18n/localeParity.test.ts.
 */
declare module 'i18next' {
  interface CustomTypeOptions {
    defaultNS: 'translation';
    resources: {
      translation: typeof zhTW;
    };
  }
}
