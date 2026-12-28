import { openDatabaseSync, type SQLiteDatabase } from 'expo-sqlite';
import { DATABASE_FILE_NAME } from './constants';
import { toDatabaseError } from './errors';

let client: SQLiteDatabase | null = null;

/**
 * Applies required PRAGMA settings. Centralized here (not left to individual repositories) so
 * every connection — production or test — starts from the same baseline.
 *
 * - `foreign_keys = ON`: SQLite defaults this OFF; without it, foreign key constraints are
 *   silently unenforced.
 * - `journal_mode = WAL` is NOT enabled here: it needs case-by-case evaluation (multi-process
 *   access patterns, file count implications) once real business tables exist, not a blanket
 *   "always on" default applied ahead of need.
 */
function applyPragmas(db: SQLiteDatabase): void {
  db.execSync('PRAGMA foreign_keys = ON;');
}

/**
 * Opens (or reuses) the single app-wide SQLite connection. Feature code should never call this
 * directly — go through `initializeDatabase()` / repositories instead.
 */
export function openDatabase(databaseName: string = DATABASE_FILE_NAME): SQLiteDatabase {
  if (client) return client;

  try {
    const db = openDatabaseSync(databaseName);
    applyPragmas(db);
    client = db;
    return db;
  } catch (cause) {
    throw toDatabaseError('OPEN_FAILED', cause);
  }
}

/** Returns the already-open connection. Throws if `openDatabase()` hasn't run yet. */
export function getDatabase(): SQLiteDatabase {
  if (!client) {
    throw toDatabaseError('OPEN_FAILED', new Error('getDatabase() called before openDatabase().'));
  }
  return client;
}

/** Closes and clears the app-wide connection. Primarily for test teardown. */
export function closeDatabase(): void {
  if (!client) return;
  client.closeSync();
  client = null;
}
