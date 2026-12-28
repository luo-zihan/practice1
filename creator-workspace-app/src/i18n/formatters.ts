import type { AppLanguage } from './types';

const INTL_LOCALE_TAG: Record<AppLanguage, string> = {
  'zh-TW': 'zh-Hant-TW',
  'zh-CN': 'zh-Hans-CN',
  en: 'en-US',
};

export function formatNumber(
  value: number,
  language: AppLanguage,
  options?: Intl.NumberFormatOptions,
): string {
  return new Intl.NumberFormat(INTL_LOCALE_TAG[language], options).format(value);
}

export function formatDate(
  date: Date,
  language: AppLanguage,
  options?: Intl.DateTimeFormatOptions,
): string {
  return new Intl.DateTimeFormat(
    INTL_LOCALE_TAG[language],
    options ?? { dateStyle: 'medium' },
  ).format(date);
}

export function formatDateTime(
  date: Date,
  language: AppLanguage,
  options?: Intl.DateTimeFormatOptions,
): string {
  return new Intl.DateTimeFormat(
    INTL_LOCALE_TAG[language],
    options ?? { dateStyle: 'medium', timeStyle: 'short' },
  ).format(date);
}
