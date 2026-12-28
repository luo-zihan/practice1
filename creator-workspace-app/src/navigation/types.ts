/**
 * Fixed set of five primary phone tabs. No sixth "ai" tab — see README "Primary Navigation".
 * Adding/removing a tab means editing this union AND tabConfig.ts/iconMap.ts/locale files
 * together; TypeScript will catch any of the three falling out of sync via `Record<TabKey, ...>`.
 */
export type TabKey = 'today' | 'content' | 'ideas' | 'calendar' | 'profile';

/** Kept as a distinct name from `TabKey` even though it's 1:1 today, in case a future icon set needs a different key shape than the tab itself. */
export type TabIconKey = TabKey;

export type NavigationLabelKey =
  | 'navigation.today'
  | 'navigation.content'
  | 'navigation.ideas'
  | 'navigation.calendar'
  | 'navigation.profile';

/**
 * Plain data only — no React component, no screen object. See README "Navigation Config" for
 * why: config must stay serializable/type-safe and reusable by both the router layout and any
 * future test/tooling, without importing React.
 */
export interface TabConfigEntry {
  readonly key: TabKey;
  /** Matches the Expo Router folder name under app/(tabs)/, e.g. "today" for app/(tabs)/today/. */
  readonly route: string;
  readonly labelKey: NavigationLabelKey;
  readonly iconKey: TabIconKey;
}
