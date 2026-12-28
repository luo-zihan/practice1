import { describe, expect, it } from 'vitest';
import en from '@/i18n/locales/en';
import zhCN from '@/i18n/locales/zh-CN';
import zhTW from '@/i18n/locales/zh-TW';

const PLURAL_SUFFIXES = ['_zero', '_one', '_two', '_few', '_many', '_other'];

/**
 * Flattens nested resource objects into dot-notation leaf paths, normalizing i18next plural
 * suffixes (e.g. `common.itemCount_one`, `common.itemCount_other`) down to their shared base
 * key (`common.itemCount`) first. Without this, en's legitimate one/other split (Chinese has
 * no grammatical plural, so zh-TW/zh-CN use a single bare key) would look like a parity bug.
 */
function flattenNormalizedKeys(value: unknown, prefix = ''): Set<string> {
  const keys = new Set<string>();

  if (value === null || typeof value !== 'object') {
    const suffix = PLURAL_SUFFIXES.find((s) => prefix.endsWith(s));
    keys.add(suffix ? prefix.slice(0, -suffix.length) : prefix);
    return keys;
  }

  for (const [key, nested] of Object.entries(value)) {
    const path = prefix ? `${prefix}.${key}` : key;
    for (const flattened of flattenNormalizedKeys(nested, path)) {
      keys.add(flattened);
    }
  }

  return keys;
}

describe('locale key parity', () => {
  it('zh-TW, zh-CN, and en expose the same base translation keys', () => {
    const zhTWKeys = flattenNormalizedKeys(zhTW);
    const zhCNKeys = flattenNormalizedKeys(zhCN);
    const enKeys = flattenNormalizedKeys(en);

    expect([...zhCNKeys].sort()).toEqual([...zhTWKeys].sort());
    expect([...enKeys].sort()).toEqual([...zhTWKeys].sort());
  });

  it("en's plural split for itemCount has both _one and _other", () => {
    expect(en.common).toHaveProperty('itemCount_one');
    expect(en.common).toHaveProperty('itemCount_other');
  });

  it('zh-TW / zh-CN use a single bare itemCount key (no plural split needed)', () => {
    expect(zhTW.common).toHaveProperty('itemCount');
    expect(zhCN.common).toHaveProperty('itemCount');
  });
});
