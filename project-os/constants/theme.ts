/**
 * Below are the colors that are used in the app. The colors are defined in the light and dark mode.
 * There are many other ways to style your app. For example, [Nativewind](https://www.nativewind.dev/), [Tamagui](https://tamagui.dev/), [unistyles](https://reactnativeunistyles.vercel.app), etc.
 */

import { Platform } from 'react-native';

const tintColorLight = '#0a7ea4';
const tintColorDark = '#fff';

export const Colors = {
  light: {
    text: '#11181C',
    background: '#fff',
    tint: tintColorLight,
    icon: '#687076',
    tabIconDefault: '#687076',
    tabIconSelected: tintColorLight,
  },
  dark: {
    text: '#ECEDEE',
    background: '#151718',
    tint: tintColorDark,
    icon: '#9BA1A6',
    tabIconDefault: '#9BA1A6',
    tabIconSelected: tintColorDark,
  },
};

export const Fonts = Platform.select({
  ios: {
    /** iOS `UIFontDescriptorSystemDesignDefault` */
    sans: 'system-ui',
    /** iOS `UIFontDescriptorSystemDesignSerif` */
    serif: 'ui-serif',
    /** iOS `UIFontDescriptorSystemDesignRounded` */
    rounded: 'ui-rounded',
    /** iOS `UIFontDescriptorSystemDesignMonospaced` */
    mono: 'ui-monospace',
  },
  default: {
    sans: 'normal',
    serif: 'serif',
    rounded: 'normal',
    mono: 'monospace',
  },
  web: {
    sans: "system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif",
    serif: "Georgia, 'Times New Roman', serif",
    rounded: "'SF Pro Rounded', 'Hiragino Maru Gothic ProN', Meiryo, 'MS PGothic', sans-serif",
    mono: "SFMono-Regular, Menlo, Monaco, Consolas, 'Liberation Mono', 'Courier New', monospace",
  },
});

// ---------------------------------------------------------------------------
// Project OS Design Tokens (P3.9)
//
// Direction: 理性科技藍 (rational tech blue) as the primary, low-saturation
// and soft everywhere else — a personal project workbench, not a Jira-style
// enterprise task tool. Light theme is the active theme for now; the dark
// palette exists so screens never need to hardcode colors later.
// ---------------------------------------------------------------------------

const colorsLight = {
  background: '#F6F7F9',
  surface: '#FFFFFF',
  surfaceSecondary: '#EEF1F5',
  primary: '#3462B4',
  primarySoft: '#DEE7F7',
  textPrimary: '#1D2430',
  textSecondary: '#57616F',
  textMuted: '#8B93A0',
  border: '#E1E5EB',
  divider: '#EAEDF1',
} as const;

const colorsDark = {
  background: '#11151C',
  surface: '#1A1F28',
  surfaceSecondary: '#232936',
  primary: '#7FA0DE',
  primarySoft: '#29344A',
  textPrimary: '#E8EAEE',
  textSecondary: '#AEB5C0',
  textMuted: '#757D8A',
  border: '#2A3038',
  divider: '#242A33',
} as const;

const semanticLight = {
  success: '#2E8B57',
  warning: '#B8862E',
  danger: '#C1453B',
  info: '#3A73B0',
  blocked: '#838B99',
} as const;

const semanticDark = {
  success: '#63B98A',
  warning: '#D8AB63',
  danger: '#DD8078',
  info: '#6FA0D6',
  blocked: '#969FAC',
} as const;

const taskStatusLight = {
  notStarted: '#9AA2AE',
  inProgress: '#3462B4',
  awaitingReview: '#B8862E',
  revision: '#C1453B',
  completed: '#2E8B57',
} as const;

const taskStatusDark = {
  notStarted: '#757D8A',
  inProgress: '#7FA0DE',
  awaitingReview: '#D8AB63',
  revision: '#DD8078',
  completed: '#63B98A',
} as const;

const priorityLight = {
  high: '#C1453B',
  medium: '#B8862E',
  low: '#4C8567',
} as const;

const priorityDark = {
  high: '#DD8078',
  medium: '#D8AB63',
  low: '#7FB596',
} as const;

export const Spacing = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 24,
  '2xl': 32,
} as const;

export const Radius = {
  sm: 8,
  md: 12,
  lg: 16,
  xl: 24,
  full: 999,
} as const;

export const Typography = {
  display: { fontSize: 30, fontWeight: '700', lineHeight: 38 },
  heading1: { fontSize: 24, fontWeight: '700', lineHeight: 30 },
  heading2: { fontSize: 20, fontWeight: '600', lineHeight: 26 },
  heading3: { fontSize: 17, fontWeight: '600', lineHeight: 22 },
  body: { fontSize: 15, fontWeight: '400', lineHeight: 22 },
  bodySmall: { fontSize: 13, fontWeight: '400', lineHeight: 18 },
  caption: { fontSize: 12, fontWeight: '400', lineHeight: 16 },
  label: { fontSize: 13, fontWeight: '600', lineHeight: 18 },
} as const;

export const Shadow = {
  card:
    Platform.OS === 'android'
      ? { elevation: 2 }
      : {
          shadowColor: '#000000',
          shadowOpacity: 0.06,
          shadowRadius: 8,
          shadowOffset: { width: 0, height: 2 },
        },
} as const;

export const Theme = {
  light: {
    colors: colorsLight,
    semantic: semanticLight,
    taskStatus: taskStatusLight,
    priority: priorityLight,
  },
  dark: {
    colors: colorsDark,
    semantic: semanticDark,
    taskStatus: taskStatusDark,
    priority: priorityDark,
  },
  spacing: Spacing,
  radius: Radius,
  typography: Typography,
  shadow: Shadow,
} as const;
