import { describe, expect, it } from 'vitest';
import { DATABASE_FORMAT_VERSION } from '@/database/constants';
import type { AppDrizzleClient } from '@/database/drizzleClient';
import { checkDatabaseHealth } from '@/database/healthCheck';
import type { SQLiteDatabase } from 'expo-sqlite';

interface FakeMetadataRow {
  schemaVersion: number;
  databaseFormatVersion: number;
  lastMigrationId: string | null;
}

function fakeDrizzleClient(metadataRow: FakeMetadataRow | undefined): AppDrizzleClient {
  const chain = {
    from: () => chain,
    where: () => chain,
    limit: () => chain,
    all: () => (metadataRow ? [metadataRow] : []),
  };
  return { select: () => chain } as unknown as AppDrizzleClient;
}

function fakeSqliteClient(
  options: { selectOk?: boolean; migrationTableExists?: boolean } = {},
): SQLiteDatabase {
  const { selectOk = true, migrationTableExists = true } = options;
  return {
    getFirstSync: (sql: string) => {
      if (sql === 'SELECT 1') {
        if (!selectOk) throw new Error('database is closed');
        return { 1: 1 };
      }
      if (sql.includes('__drizzle_migrations')) {
        return migrationTableExists ? { name: '__drizzle_migrations' } : null;
      }
      return null;
    },
  } as unknown as SQLiteDatabase;
}

describe('checkDatabaseHealth', () => {
  it('returns healthy when select works, metadata row exists, and formats match', () => {
    const result = checkDatabaseHealth(
      fakeDrizzleClient({
        schemaVersion: 1,
        databaseFormatVersion: DATABASE_FORMAT_VERSION,
        lastMigrationId: '0000_initial_metadata',
      }),
      fakeSqliteClient(),
    );

    expect(result.status).toBe('healthy');
    expect(result.databaseFormatVersion).toBe(DATABASE_FORMAT_VERSION);
    expect(result.migrationVersion).toBe('0000_initial_metadata');
  });

  it('returns failed (not a raw exception) when the basic SELECT throws, and never leaks the raw message', () => {
    const result = checkDatabaseHealth(
      fakeDrizzleClient(undefined),
      fakeSqliteClient({ selectOk: false }),
    );

    expect(result.status).toBe('failed');
    expect(result.safeMessage).toBeDefined();
    expect(result.safeMessage).not.toContain('database is closed');
  });

  it('returns degraded (not healthy, not failed) when the metadata row is missing', () => {
    const result = checkDatabaseHealth(fakeDrizzleClient(undefined), fakeSqliteClient());
    expect(result.status).toBe('degraded');
  });

  it('returns degraded when migration tracking is not readable', () => {
    const result = checkDatabaseHealth(
      fakeDrizzleClient({
        schemaVersion: 1,
        databaseFormatVersion: DATABASE_FORMAT_VERSION,
        lastMigrationId: '0000_initial_metadata',
      }),
      fakeSqliteClient({ migrationTableExists: false }),
    );
    expect(result.status).toBe('degraded');
  });

  it('returns degraded when databaseFormatVersion does not match the running app', () => {
    const result = checkDatabaseHealth(
      fakeDrizzleClient({
        schemaVersion: 1,
        databaseFormatVersion: DATABASE_FORMAT_VERSION + 1,
        lastMigrationId: '0000_initial_metadata',
      }),
      fakeSqliteClient(),
    );
    expect(result.status).toBe('degraded');
  });

  it('never returns a bare boolean — status is always one of the three typed values', () => {
    const result = checkDatabaseHealth(fakeDrizzleClient(undefined), fakeSqliteClient());
    expect(['healthy', 'degraded', 'failed']).toContain(result.status);
  });
});
