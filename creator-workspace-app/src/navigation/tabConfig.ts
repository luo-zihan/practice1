import type { TabConfigEntry } from './types';

/**
 * Fixed visual order — must match the bottom navigation exactly: today, content, ideas,
 * calendar, profile. No sixth "ai" tab (see README "Primary Navigation"). `BottomTabBar.tsx`
 * iterates this array (not React Navigation's `state.routes`) specifically so order is always
 * exactly this, independent of file-system discovery order.
 */
export const TAB_CONFIG: readonly TabConfigEntry[] = [
  { key: 'today', route: 'today', labelKey: 'navigation.today', iconKey: 'today' },
  { key: 'content', route: 'content', labelKey: 'navigation.content', iconKey: 'content' },
  { key: 'ideas', route: 'ideas', labelKey: 'navigation.ideas', iconKey: 'ideas' },
  { key: 'calendar', route: 'calendar', labelKey: 'navigation.calendar', iconKey: 'calendar' },
  { key: 'profile', route: 'profile', labelKey: 'navigation.profile', iconKey: 'profile' },
];
