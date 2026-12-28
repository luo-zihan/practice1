import { drizzle, type ExpoSQLiteDatabase } from 'drizzle-orm/expo-sqlite';
import type { SQLiteDatabase } from 'expo-sqlite';
import * as schema from './schema';

export type AppDrizzleClient = ExpoSQLiteDatabase<typeof schema>;

let drizzleClient: AppDrizzleClient | null = null;

/**
 * Wraps a raw expo-sqlite connection in a typed Drizzle client. Feature/domain code must go
 * through this (or a repository built on it) — never import `expo-sqlite` directly to run SQL.
 */
export function createDrizzleClient(sqliteClient: SQLiteDatabase): AppDrizzleClient {
  return drizzle(sqliteClient, { schema });
}

export function getDrizzleClient(sqliteClient: SQLiteDatabase): AppDrizzleClient {
  if (!drizzleClient) {
    drizzleClient = createDrizzleClient(sqliteClient);
  }
  return drizzleClient;
}

/** Test/teardown only — forces the next `getDrizzleClient()` call to build a fresh instance. */
export function resetDrizzleClient(): void {
  drizzleClient = null;
}
