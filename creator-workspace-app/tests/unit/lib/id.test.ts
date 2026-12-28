import { describe, expect, it } from 'vitest';
import { defaultIdGenerator, generateUuidV4 } from '@/lib/id';

const UUID_V4_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

describe('generateUuidV4', () => {
  it('produces a well-formed UUID v4 string', () => {
    expect(generateUuidV4()).toMatch(UUID_V4_PATTERN);
  });

  it('produces different values on successive calls', () => {
    expect(generateUuidV4()).not.toBe(generateUuidV4());
  });
});

describe('defaultIdGenerator', () => {
  it('delegates to generateUuidV4', () => {
    expect(defaultIdGenerator.generate()).toMatch(UUID_V4_PATTERN);
  });
});
