import { describe, expect, it } from 'vitest';
import type { BackupManifest } from '@/database/backup/backupManifest';

/**
 * Contract-only type (see src/database/backup/README.md — no implementation this milestone).
 * This test exists so the field set can't silently drift without a deliberate, reviewed change:
 * it locks the exact key list a future backup implementation must produce.
 */
describe('BackupManifest (contract only, not implemented)', () => {
  it('has exactly the fields the future backup/restore contract needs', () => {
    const sample: BackupManifest = {
      backupFormatVersion: 1,
      databaseFormatVersion: 1,
      schemaVersion: 1,
      createdAt: '2026-01-01T00:00:00.000Z',
      appVersion: '1.0.0',
      entityCounts: {},
      checksum: 'sha256:placeholder',
      compatibility: 'COMPATIBLE_CURRENT',
    };

    expect(Object.keys(sample).sort()).toEqual(
      [
        'backupFormatVersion',
        'databaseFormatVersion',
        'schemaVersion',
        'createdAt',
        'appVersion',
        'entityCounts',
        'checksum',
        'compatibility',
      ].sort(),
    );
  });
});
