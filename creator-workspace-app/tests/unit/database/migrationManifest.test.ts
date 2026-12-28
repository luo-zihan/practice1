import { describe, expect, it } from 'vitest';
import {
  buildMigrationManifest,
  getMigrationManifest,
  validateMigrationManifest,
} from '@/database/migrations/migrationManifest';
import { MIGRATION_RISK_REGISTRY } from '@/database/migrations/migrationRiskRegistry';

describe('buildMigrationManifest', () => {
  it('merges journal entries with the risk registry and sorts by order', () => {
    const manifest = buildMigrationManifest(
      {
        entries: [
          { idx: 1, tag: 'b', when: 200 },
          { idx: 0, tag: 'a', when: 100 },
        ],
      },
      { a: 'SAFE', b: 'DATA_TRANSFORM' },
    );
    expect(manifest.entries.map((e) => e.id)).toEqual(['a', 'b']);
    expect(manifest.entries[0]).toMatchObject({ id: 'a', order: 0, whenMillis: 100, risk: 'SAFE' });
  });

  it('marks entries missing from the risk registry as risk: null instead of defaulting silently', () => {
    const manifest = buildMigrationManifest({ entries: [{ idx: 0, tag: 'a', when: 1 }] }, {});
    expect(manifest.entries[0]?.risk).toBeNull();
  });
});

describe('validateMigrationManifest', () => {
  it('is valid for a clean, gap-free, fully-classified manifest', () => {
    const manifest = buildMigrationManifest(
      {
        entries: [
          { idx: 0, tag: 'a', when: 1 },
          { idx: 1, tag: 'b', when: 2 },
        ],
      },
      { a: 'SAFE', b: 'SAFE' },
    );
    const result = validateMigrationManifest(manifest);
    expect(result).toEqual({ valid: true, issues: [] });
  });

  it('flags duplicate ids', () => {
    const manifest = buildMigrationManifest(
      {
        entries: [
          { idx: 0, tag: 'a', when: 1 },
          { idx: 1, tag: 'a', when: 2 },
        ],
      },
      { a: 'SAFE' },
    );
    const result = validateMigrationManifest(manifest);
    expect(result.valid).toBe(false);
    expect(result.issues.some((i) => i.includes('Duplicate migration id'))).toBe(true);
  });

  it('flags duplicate orders', () => {
    const manifest = buildMigrationManifest(
      {
        entries: [
          { idx: 0, tag: 'a', when: 1 },
          { idx: 0, tag: 'b', when: 2 },
        ],
      },
      { a: 'SAFE', b: 'SAFE' },
    );
    const result = validateMigrationManifest(manifest);
    expect(result.valid).toBe(false);
    expect(result.issues.some((i) => i.includes('Duplicate migration order'))).toBe(true);
  });

  it('flags a gap in the order sequence', () => {
    const manifest = buildMigrationManifest(
      {
        entries: [
          { idx: 0, tag: 'a', when: 1 },
          { idx: 2, tag: 'b', when: 2 },
        ],
      },
      { a: 'SAFE', b: 'SAFE' },
    );
    const result = validateMigrationManifest(manifest);
    expect(result.valid).toBe(false);
    expect(result.issues.some((i) => i.includes('gap'))).toBe(true);
  });

  it('flags a missing risk classification', () => {
    const manifest = buildMigrationManifest({ entries: [{ idx: 0, tag: 'a', when: 1 }] }, {});
    const result = validateMigrationManifest(manifest);
    expect(result.valid).toBe(false);
    expect(result.issues.some((i) => i.includes('risk classification'))).toBe(true);
  });
});

describe('getMigrationManifest (real journal + real registry)', () => {
  it('is valid and every entry is SAFE this milestone', () => {
    const manifest = getMigrationManifest();
    const result = validateMigrationManifest(manifest);
    expect(result).toEqual({ valid: true, issues: [] });
    for (const entry of manifest.entries) {
      expect(entry.risk).toBe('SAFE');
    }
  });

  it('every real journal entry has a risk registry entry (registry cannot silently drift)', () => {
    const manifest = getMigrationManifest();
    for (const entry of manifest.entries) {
      expect(MIGRATION_RISK_REGISTRY[entry.id]).toBeDefined();
    }
  });
});
