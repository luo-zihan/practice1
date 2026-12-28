/**
 * `common.itemCount` is intentionally split into `_one`/`_other` here (unlike zh-TW/zh-CN,
 * which use a single bare key since Chinese has no grammatical plural). This is the one
 * deliberate exception to "same key shape across locales" — see
 * tests/unit/i18n/localeParity.test.ts, which normalizes plural suffixes before comparing.
 */
const en = {
  common: {
    appName: 'Creator Workspace',
    confirm: 'Confirm',
    cancel: 'Cancel',
    retry: 'Retry',
    close: 'Close',
    itemCount_one: '{{count}} item',
    itemCount_other: '{{count}} items',
    comingSoon: 'This feature will be built in a later phase.',
  },
  navigation: {
    today: 'Today',
    content: 'Content',
    ideas: 'Ideas',
    calendar: 'Calendar',
    profile: 'Profile',
  },
  baseline: {
    engineeringReady: 'Engineering baseline established',
    phase: '{{phase}}',
  },
  theme: {
    system: 'System',
    light: 'Light',
    dark: 'Dark',
  },
  language: {
    system: 'System',
    traditionalChinese: '繁體中文',
    simplifiedChinese: '简体中文',
    english: 'English',
  },
  error: {
    unexpected: {
      title: 'An unexpected error occurred',
      restart: 'Please restart the app',
    },
  },
  startup: {
    initializing: {
      title: 'Starting up',
      description: 'Preparing local data, please wait.',
    },
    failed: {
      title: 'Startup failed',
      description: 'Something went wrong while starting the app. You can try again.',
    },
    blocked: {
      title: "Can't open right now",
      description: "To protect your data, the app can't safely continue starting up.",
      newerDatabase:
        "This data was created by a newer version of the app and can't be safely opened by this version.",
      corruptedDatabase:
        "The local data is in an unexpected state and its integrity can't be confirmed.",
      recheck: 'Check again',
    },
  },
} as const;

export default en;
