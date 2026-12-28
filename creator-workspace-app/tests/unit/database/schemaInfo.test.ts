import { describe, expect, it, vi } from 'vitest';
import type { SQLiteDatabase } from 'expo-sqlite';
import { getDatabaseSchemaInfo } from '@/database/schemaInfo';
import { DATABASE_FORMAT_VERSION } from '@/database/constants';
import type { AppDrizzleClient } from '@/database/drizzleClient';

vi.mock('@/database/migrations/migrationManifest', () => ({
  getMigrationManifest: () => ({
    entries: [{ id: '0000_a', order: 0, whenMillis: 100, risk: 'SAFE' }],
  }),
}));

function fakeDrizzleClient(metadataRow: Record<string, unknown> | undefined): AppDrizzleClient {
  const chain = {
    from: () => chain,
    where: () => chain,
    limit: () => chain,
    all: () => (metadataRow ? [metadataRow] : []),
    get: () => metadataRow,
  };
  return { select: () => chain } as unknown as AppDrizzleClient;
}

function fakeSqliteClient(options: {
  migrationRows?: { created_at: number }[];
  foreignKeys?: number;
}): SQLiteDatabase {
  const { migrationRows = [{ created_at: 100 }], foreignKeys = 1 } = options;
  return {
    getFirstSync: (sql: string) => {
      if (sql === 'SELECT 1') return { 1: 1 };
      if (sql.includes('__drizzle_migrations')) return { name: '__drizzle_migrations' };
      if (sql === 'PRAGMA foreign_keys') return { foreign_keys: foreignKeys };
      return null;
    },
    getAllSync: () => migrationRows,
  } as unknown as SQLiteDatabase;
}

describe('getDatabaseSchemaInfo', () => {
  it('returns a full infrastructure-only snapshot for a healthy, current, FK-enabled database', () => {
    const info = getDatabaseSchemaInfo(
      fakeDrizzleClient({
        schemaVersion: 1,
        databaseFormatVersion: DATABASE_FORMAT_VERSION,
        lastMigrationId: '0000_a',
      }),
      fakeSqliteClient({}),
    );

    expect(info).toEqual({
      schemaVersion: 1,
      databaseFormatVersion: DATABASE_FORMAT_VERSION,
      latestMigrationId: '0000_a',
      migrationCount: 1,
      foreignKeysEnabled: true,
      health: 'healthy',
      compatibility: 'COMPATIBLE_CURRENT',
    });
  });

  it('reports foreignKeysEnabled: false when PRAGMA foreign_keys is off', () => {
    const info = getDatabaseSchemaInfo(
      fakeDrizzleClient({
        schemaVersion: 1,
        databaseFormatVersion: DATABASE_FORMAT_VERSION,
        lastMigrationId: '0000_a',
      }),
      fakeSqliteClient({ foreignKeys: 0 }),
    );
    expect(info.foreignKeysEnabled).toBe(false);
  });

  it('never includes business/user content fields — only infrastructure keys', () => {
    const info = getDatabaseSchemaInfo(
      fakeDrizzleClient({
        schemaVersion: 1,
        databaseFormatVersion: DATABASE_FORMAT_VERSION,
        lastMigrationId: '0000_a',
      }),
      fakeSqliteClient({}),
    );
    expect(Object.keys(info).sort()).toEqual(
      [
        'schemaVersion',
        'databaseFormatVersion',
        'latestMigrationId',
        'migrationCount',
        'foreignKeysEnabled',
        'health',
        'compatibility',
      ].sort(),
    );
  });
});
