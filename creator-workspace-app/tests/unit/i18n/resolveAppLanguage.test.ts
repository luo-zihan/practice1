import { describe, expect, it } from 'vitest';
import { resolveAppLanguageFromSystemLocale, resolveLanguageMode } from '@/i18n/resolveAppLanguage';

describe('resolveAppLanguageFromSystemLocale', () => {
  it('1. zh + Hant + TW region resolves zh-TW', () => {
    expect(
      resolveAppLanguageFromSystemLocale({
        languageCode: 'zh',
        languageScriptCode: 'Hant',
        regionCode: 'TW',
      }),
    ).toBe('zh-TW');
  });

  it('2. zh + Hant, no region, resolves zh-TW', () => {
    expect(
      resolveAppLanguageFromSystemLocale({
        languageCode: 'zh',
        languageScriptCode: 'Hant',
        regionCode: null,
      }),
    ).toBe('zh-TW');
  });

  it('3. zh + Hans + CN region resolves zh-CN', () => {
    expect(
      resolveAppLanguageFromSystemLocale({
        languageCode: 'zh',
        languageScriptCode: 'Hans',
        regionCode: 'CN',
      }),
    ).toBe('zh-CN');
  });

  it('4. zh + Hans, no region, resolves zh-CN', () => {
    expect(
      resolveAppLanguageFromSystemLocale({
        languageCode: 'zh',
        languageScriptCode: 'Hans',
        regionCode: null,
      }),
    ).toBe('zh-CN');
  });

  it('5. en-US resolves en', () => {
    expect(
      resolveAppLanguageFromSystemLocale({
        languageCode: 'en',
        languageScriptCode: 'Latn',
        regionCode: 'US',
      }),
    ).toBe('en');
  });

  it('6a. an unrecognized zh locale (no script, no known region) falls back to zh-TW', () => {
    expect(
      resolveAppLanguageFromSystemLocale({
        languageCode: 'zh',
        languageScriptCode: null,
        regionCode: null,
      }),
    ).toBe('zh-TW');
  });

  it('6b. completely missing locale data falls back to zh-TW', () => {
    expect(resolveAppLanguageFromSystemLocale(null)).toBe('zh-TW');
    expect(resolveAppLanguageFromSystemLocale(undefined)).toBe('zh-TW');
    expect(
      resolveAppLanguageFromSystemLocale({
        languageCode: null,
        languageScriptCode: null,
        regionCode: null,
      }),
    ).toBe('zh-TW');
  });

  it('6c. a non-Chinese, non-English locale falls back to en (not zh-TW)', () => {
    expect(
      resolveAppLanguageFromSystemLocale({
        languageCode: 'ja',
        languageScriptCode: null,
        regionCode: 'JP',
      }),
    ).toBe('en');
  });

  it('region-only disambiguation works without a script code (HK, MO, SG)', () => {
    expect(
      resolveAppLanguageFromSystemLocale({
        languageCode: 'zh',
        languageScriptCode: null,
        regionCode: 'HK',
      }),
    ).toBe('zh-TW');
    expect(
      resolveAppLanguageFromSystemLocale({
        languageCode: 'zh',
        languageScriptCode: null,
        regionCode: 'MO',
      }),
    ).toBe('zh-TW');
    expect(
      resolveAppLanguageFromSystemLocale({
        languageCode: 'zh',
        languageScriptCode: null,
        regionCode: 'SG',
      }),
    ).toBe('zh-CN');
  });
});

describe('resolveLanguageMode', () => {
  it('7. forced zh-TW ignores system locale', () => {
    expect(
      resolveLanguageMode('zh-TW', {
        languageCode: 'en',
        languageScriptCode: 'Latn',
        regionCode: 'US',
      }),
    ).toBe('zh-TW');
  });

  it('8. forced zh-CN ignores system locale', () => {
    expect(
      resolveLanguageMode('zh-CN', {
        languageCode: 'en',
        languageScriptCode: 'Latn',
        regionCode: 'US',
      }),
    ).toBe('zh-CN');
  });

  it('9. forced en ignores system locale', () => {
    expect(
      resolveLanguageMode('en', {
        languageCode: 'zh',
        languageScriptCode: 'Hant',
        regionCode: 'TW',
      }),
    ).toBe('en');
  });

  it('system mode delegates to resolveAppLanguageFromSystemLocale', () => {
    expect(
      resolveLanguageMode('system', {
        languageCode: 'zh',
        languageScriptCode: 'Hans',
        regionCode: 'CN',
      }),
    ).toBe('zh-CN');
  });
});
