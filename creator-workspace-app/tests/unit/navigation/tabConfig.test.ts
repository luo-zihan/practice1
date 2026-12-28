import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { TAB_CONFIG } from '@/navigation/tabConfig';
import { TAB_ICON_NAMES } from '@/navigation/iconMap';

const EXPECTED_ORDER = ['today', 'content', 'ideas', 'calendar', 'profile'];

describe('TAB_CONFIG', () => {
  it('has exactly five tabs', () => {
    expect(TAB_CONFIG).toHaveLength(5);
  });

  it('is in the fixed order: today, content, ideas, calendar, profile', () => {
    expect(TAB_CONFIG.map((tab) => tab.key)).toEqual(EXPECTED_ORDER);
  });

  it('does not contain a sixth "ai" tab', () => {
    const keys: string[] = TAB_CONFIG.map((tab) => tab.key);
    expect(keys).toHaveLength(5);
    expect(keys.includes('ai')).toBe(false);
  });

  it('every entry has a route matching its key, a navigation.* labelKey, and an iconKey', () => {
    for (const tab of TAB_CONFIG) {
      expect(tab.route).toBe(tab.key);
      expect(tab.labelKey).toBe(`navigation.${tab.key}`);
      expect(tab.iconKey).toBe(tab.key);
    }
  });

  it('every tab has a corresponding icon name entry (ios/android/web)', () => {
    for (const tab of TAB_CONFIG) {
      const icon = TAB_ICON_NAMES[tab.iconKey];
      expect(icon).toBeDefined();
      expect(icon.ios).toBeTruthy();
      expect(icon.android).toBeTruthy();
      expect(icon.web).toBeTruthy();
    }
  });
});

describe('app/(tabs)/_layout.tsx', () => {
  const layoutPath = path.resolve(__dirname, '../../../app/(tabs)/_layout.tsx');
  const source = fs.readFileSync(layoutPath, 'utf8');

  it('sets initialRouteName to "today" — the default route', () => {
    expect(source).toContain('initialRouteName="today"');
  });

  it('hides the default Stack/tab header — each screen renders its own H1', () => {
    expect(source).toContain('headerShown: false');
  });

  it('sets backBehavior="none" — verified on-device: any un-prevented "history" cycling landed on an unrelated tab, which the spec forbids (§16 "不應隨機切上一個 tab"); "none" makes every tab root exit predictably instead', () => {
    expect(source).toContain('backBehavior="none"');
  });

  // Screens are NOT declared as explicit <Tabs.Screen name="..."> here — file-based discovery
  // is used instead. An explicit-declaration + nested today/index.tsx folder structure was
  // tried first and produced a real on-device crash ("Couldn't find a screen named 'today' to
  // use as initialRouteName") that never surfaced in typecheck/lint/unit tests — see
  // ../../../src/navigation/README.md "Route Structure" and "A Real On-Device Bug".
  it('does not use nested today/index.tsx-style folders — flat files under app/(tabs)/', () => {
    const tabsDir = path.resolve(__dirname, '../../../app/(tabs)');
    for (const tab of EXPECTED_ORDER) {
      expect(fs.existsSync(path.join(tabsDir, `${tab}.tsx`))).toBe(true);
      expect(fs.existsSync(path.join(tabsDir, tab))).toBe(false);
    }
  });
});

describe('app/index.tsx', () => {
  const indexPath = path.resolve(__dirname, '../../../app/index.tsx');
  const source = fs.readFileSync(indexPath, 'utf8');

  it('redirects to /today', () => {
    expect(source).toContain('/today');
    expect(source).toContain('Redirect');
  });

  // Whether it still *imports* BaselineScreen (as opposed to just mentioning it in a comment,
  // which this file's doc comment legitimately does) is covered by the AST-based architecture
  // guard test in tests/architecture/dependency-boundaries.test.ts, not here.
});
