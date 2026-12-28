/**
 * Canonical key shape — src/i18n/i18next.d.ts types t() against this file. zh-CN.ts and en.ts
 * must cover the same base keys (checked at runtime by tests/unit/i18n/localeParity.test.ts,
 * not by the TypeScript compiler — see that test file for why `_one`/`_other` plural suffixes
 * make a strict structural `satisfies` check impractical across locales).
 */
const zhTW = {
  common: {
    appName: '創作者工作台',
    confirm: '確認',
    cancel: '取消',
    retry: '重試',
    close: '關閉',
    itemCount: '{{count}} 個項目',
    comingSoon: '此功能將於後續階段建立',
  },
  navigation: {
    today: '今日',
    content: '內容',
    ideas: '靈感',
    calendar: '日曆',
    profile: '我的',
  },
  baseline: {
    engineeringReady: '工程基線已建立',
    phase: '{{phase}}',
  },
  theme: {
    system: '系統',
    light: '淺色',
    dark: '深色',
  },
  language: {
    system: '系統',
    traditionalChinese: '繁體中文',
    simplifiedChinese: '简体中文',
    english: 'English',
  },
  error: {
    unexpected: {
      title: '應用程式發生未預期錯誤',
      restart: '請重新啟動應用程式',
    },
  },
  startup: {
    initializing: {
      title: '正在啟動',
      description: '正在準備本機資料，請稍候',
    },
    failed: {
      title: '啟動失敗',
      description: '應用程式初始化時發生問題，你可以再試一次。',
    },
    blocked: {
      title: '無法開啟',
      description: '為了保護你的資料，應用程式目前無法安全地繼續啟動。',
      newerDatabase: '此資料由較新版本的 App 建立，目前版本無法安全開啟。',
      corruptedDatabase: '本機資料狀態異常，無法確認資料完整性。',
      recheck: '重新檢查',
    },
  },
} as const;

export default zhTW;
