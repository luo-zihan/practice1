import { describe, expect, it } from 'vitest';
import en from '@/i18n/locales/en';
import zhCN from '@/i18n/locales/zh-CN';
import zhTW from '@/i18n/locales/zh-TW';

describe('navigation.* labels (P4.10 spec §7)', () => {
  it('zh-TW', () => {
    expect(zhTW.navigation).toEqual({
      today: '今日',
      content: '內容',
      ideas: '靈感',
      calendar: '日曆',
      profile: '我的',
    });
  });

  it('zh-CN', () => {
    expect(zhCN.navigation).toEqual({
      today: '今天',
      content: '内容',
      ideas: '灵感',
      calendar: '日历',
      profile: '我的',
    });
  });

  it('en', () => {
    expect(en.navigation).toEqual({
      today: 'Today',
      content: 'Content',
      ideas: 'Ideas',
      calendar: 'Calendar',
      profile: 'Profile',
    });
  });
});
