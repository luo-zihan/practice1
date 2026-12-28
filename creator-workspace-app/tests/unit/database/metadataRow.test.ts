import { describe, expect, it } from 'vitest';
import type { AppDrizzleClient } from '@/database/drizzleClient';
import { readMetadataRow, type DatabaseMetadataRow } from '@/database/repositories/metadataRow';

function fakeDrizzleClient(getImpl: () => DatabaseMetadataRow | undefined): AppDrizzleClient {
  const chain = {
    from: () => chain,
    where: () => chain,
    limit: () => chain,
    get: getImpl,
  };
  return { select: () => chain } as unknown as AppDrizzleClient;
}

describe('readMetadataRow', () => {
  it('returns the row when it exists', () => {
    const row: DatabaseMetadataRow = {
      id: 1,
      schemaVersion: 1,
      databaseFormatVersion: 1,
      lastMigrationId: '0000_initial_metadata',
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    };
    const result = readMetadataRow(fakeDrizzleClient(() => row));
    expect(result).toEqual(row);
  });

  it('returns undefined when the row does not exist but the table does', () => {
    const result = readMetadataRow(fakeDrizzleClient(() => undefined));
    expect(result).toBeUndefined();
  });

  /**
   * Regression test: on a genuinely fresh database (real file, zero tables — the first migration
   * hasn't run yet), the `database_metadata` table itself doesn't exist. Reproduced live on
   * Android emulator during P4.11 startup-integration verification, where this previously
   * surfaced as a raw `SQLiteError: no such table: database_metadata` bubbling all the way up to
   * a FAILED/UNKNOWN startup state on every first install — evaluateDatabaseState() (lifecycle.ts)
   * calls this *before* any migration runs, specifically to classify a fresh database as
   * `COMPATIBLE_MIGRATION_REQUIRED`, so "table missing" must be indistinguishable from "row
   * missing" here, exactly like readMigrationHistory() already treats a missing
   * `__drizzle_migrations` table as `tableExists: false` rather than throwing.
   */
  it('returns undefined (not a thrown error) when the table itself does not exist yet', () => {
    const client = fakeDrizzleClient(() => {
      throw new Error(
        "Call to function 'NativeDatabase.prepareSync' has been rejected.\n→ Caused by: Error code 1: no such table: database_metadata",
      );
    });
    expect(() => readMetadataRow(client)).not.toThrow();
    expect(readMetadataRow(client)).toBeUndefined();
  });

  it('still throws for an unrelated, unexpected error (not silently swallowed)', () => {
    const client = fakeDrizzleClient(() => {
      throw new Error('database disk image is malformed');
    });
    expect(() => readMetadataRow(client)).toThrow('database disk image is malformed');
  });
});
