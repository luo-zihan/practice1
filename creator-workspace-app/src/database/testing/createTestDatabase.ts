import { drizzle } from 'drizzle-orm/expo-sqlite';
import { openDatabaseSync, type SQLiteDatabase } from 'expo-sqlite';
import type { AppDrizzleClient } from '../drizzleClient';
import * as schema from '../schema';

export interface TestDatabase {
  readonly sqliteClient: SQLiteDatabase;
  readonly drizzleClient: AppDrizzleClient;
  close(): void;
}

/**
 * Opens a fresh `:memory:` SQLite database (standard SQLite convention, not
 * expo-sqlite-specific) — never touches the production `creator-workspace.db` file. Callers
 * are responsible for running `runMigrations()` against the returned client if they need
 * schema present; this helper only opens the connection and applies the same PRAGMA baseline
 * as production.
 *
 * This can only run where expo-sqlite's native module is actually available (a real Android/iOS
 * runtime, or jest-expo's native test environment if/when it links the module) — Vitest's plain
 * Node environment cannot load it. See src/database/README.md for the test-layering strategy.
 */
export function createTestDatabase(): TestDatabase {
  const sqliteClient = openDatabaseSync(':memory:');
  sqliteClient.execSync('PRAGMA foreign_keys = ON;');
  const drizzleClient = drizzle(sqliteClient, { schema });

  return {
    sqliteClient,
    drizzleClient,
    close() {
      sqliteClient.closeSync();
    },
  };
}
