import type { AndroidSymbol, SFSymbol } from 'expo-symbols';
import type { TabIconKey } from './types';

export interface TabIconName {
  readonly ios: SFSymbol;
  readonly android: AndroidSymbol;
  readonly web: AndroidSymbol;
}

/**
 * `expo-symbols` (already a project dependency — SF Symbols on iOS, Material Symbols on
 * Android/web, no new icon library added) needs a per-platform name since the two symbol sets
 * don't share naming. Names below are verified to exist in each platform's actual type union
 * (`sf-symbols-typescript` / expo-symbols' generated `AndroidSymbol`), not guessed.
 */
export const TAB_ICON_NAMES: Readonly<Record<TabIconKey, TabIconName>> = {
  today: { ios: 'checklist', android: 'today', web: 'today' },
  content: { ios: 'doc.text', android: 'description', web: 'description' },
  ideas: { ios: 'lightbulb', android: 'lightbulb', web: 'lightbulb' },
  calendar: { ios: 'calendar', android: 'calendar_today', web: 'calendar_today' },
  profile: { ios: 'person', android: 'person', web: 'person' },
};
