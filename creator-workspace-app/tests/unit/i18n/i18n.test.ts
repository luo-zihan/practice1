import { afterEach, describe, expect, it } from 'vitest';
import { i18next } from '@/i18n/i18n';

describe('i18next instance', () => {
  afterEach(async () => {
    await i18next.changeLanguage('zh-TW');
  });

  it('interpolates {{phase}} into baseline.phase', async () => {
    await i18next.changeLanguage('zh-TW');
    expect(i18next.t('baseline.phase', { phase: 'P4.1' })).toBe('P4.1');

    await i18next.changeLanguage('en');
    expect(i18next.t('baseline.phase', { phase: 'P4.1' })).toBe('P4.1');
  });

  it('pluralizes common.itemCount correctly in en (singular vs plural)', async () => {
    await i18next.changeLanguage('en');
    expect(i18next.t('common.itemCount', { count: 1 })).toBe('1 item');
    expect(i18next.t('common.itemCount', { count: 5 })).toBe('5 items');
  });

  it('falls back to a single bare-key form for zh-TW / zh-CN regardless of count', async () => {
    await i18next.changeLanguage('zh-TW');
    expect(i18next.t('common.itemCount', { count: 1 })).toBe('1 個項目');
    expect(i18next.t('common.itemCount', { count: 5 })).toBe('5 個項目');

    await i18next.changeLanguage('zh-CN');
    expect(i18next.t('common.itemCount', { count: 1 })).toBe('1 个项目');
    expect(i18next.t('common.itemCount', { count: 5 })).toBe('5 个项目');
  });

  it('resolves the same key differently per active language', async () => {
    await i18next.changeLanguage('zh-TW');
    expect(i18next.t('common.appName')).toBe('創作者工作台');

    await i18next.changeLanguage('zh-CN');
    expect(i18next.t('common.appName')).toBe('创作者工作台');

    await i18next.changeLanguage('en');
    expect(i18next.t('common.appName')).toBe('Creator Workspace');
  });
});
