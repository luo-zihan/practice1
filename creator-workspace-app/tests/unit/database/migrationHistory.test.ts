import { describe, expect, it } from 'vitest';
import type { SQLiteDatabase } from 'expo-sqlite';
import { readMigrationHistory } from '@/database/migrations/migrationHistory';
import type { MigrationManifest } from '@/database/migrations/types';

const manifest: MigrationManifest = {
  entries: [
    { id: '0000_a', order: 0, whenMillis: 100, risk: 'SAFE' },
    { id: '0001_b', order: 1, whenMillis: 200, risk: 'SAFE' },
  ],
};

function fakeSqliteClient(options: {
  tableExists?: boolean;
  rows?: { created_at: number }[];
  throwOnSelect?: boolean;
}): SQLiteDatabase {
  const { tableExists = true, rows = [], throwOnSelect = false } = options;
  return {
    getFirstSync: (sql: string) => {
      if (sql.includes('__drizzle_migrations')) {
        return tableExists ? { name: '__drizzle_migrations' } : null;
      }
      return null;
    },
    getAllSync: () => {
      if (throwOnSelect) throw new Error('sqlite: disk I/O error');
      return rows;
    },
  } as unknown as SQLiteDatabase;
}

describe('readMigrationHistory', () => {
  it('returns tableExists: false with no throw when the tracking table does not exist (fresh DB)', () => {
    const result = readMigrationHistory(fakeSqliteClient({ tableExists: false }), manifest);
    expect(result).toEqual({ applied: [], tableExists: false, queryOk: true });
  });

  it('correlates applied rows to manifest ids by created_at == whenMillis', () => {
    const result = readMigrationHistory(
      fakeSqliteClient({ rows: [{ created_at: 100 }, { created_at: 200 }] }),
      manifest,
    );
    expect(result.tableExists).toBe(true);
    expect(result.queryOk).toBe(true);
    expect(result.applied).toEqual([
      { createdAtMillis: 100, manifestId: '0000_a' },
      { createdAtMillis: 200, manifestId: '0001_b' },
    ]);
  });

  it('marks a row with no matching manifest entry as an unknown applied migration (manifestId: null)', () => {
    const result = readMigrationHistory(
      fakeSqliteClient({ rows: [{ created_at: 999 }] }),
      manifest,
    );
    expect(result.applied).toEqual([{ createdAtMillis: 999, manifestId: null }]);
  });

  it('returns queryOk: false (not a thrown error, and distinct from a fresh missing table) when the table exists but the query fails', () => {
    const result = readMigrationHistory(fakeSqliteClient({ throwOnSelect: true }), manifest);
    expect(result).toEqual({ applied: [], tableExists: true, queryOk: false });
  });
});
