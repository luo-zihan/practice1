import type { SQLiteDatabase } from 'expo-sqlite';
import type { AppliedMigrationRecord, MigrationHistory, MigrationManifest } from './types';

interface DrizzleMigrationRow {
  readonly created_at: number;
}

function isMigrationTrackingTablePresent(sqliteClient: SQLiteDatabase): boolean {
  try {
    const row = sqliteClient.getFirstSync<{ name: string }>(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name = '__drizzle_migrations'",
    );
    return row != null;
  } catch {
    return false;
  }
}

/**
 * Reads `__drizzle_migrations` and correlates each applied row back to a manifest entry by
 * `created_at` == manifest entry's `whenMillis` — the only value the expo-sqlite migrator
 * actually persists per migration (it never computes a `hash`; see runMigrations.ts and
 * node_modules/drizzle-orm/sqlite-core/dialect.js). A row with no matching manifest entry is an
 * "unknown applied migration" (`manifestId: null`) — this build's manifest doesn't recognize it,
 * which is how `migrationStatus.ts` detects an ahead/incompatible database rather than silently
 * ignoring it.
 *
 * Never throws: an unreadable table (fresh database, or corruption) is a typed
 * `trackingReadable: false` result, not an exception — callers (preflight, compatibility) decide
 * what that means rather than catching a raw driver error.
 */
export function readMigrationHistory(
  sqliteClient: SQLiteDatabase,
  manifest: MigrationManifest,
): MigrationHistory {
  if (!isMigrationTrackingTablePresent(sqliteClient)) {
    return { applied: [], tableExists: false, queryOk: true };
  }

  let rows: readonly DrizzleMigrationRow[];
  try {
    rows = sqliteClient.getAllSync<DrizzleMigrationRow>(
      'SELECT created_at FROM __drizzle_migrations ORDER BY created_at ASC',
    );
  } catch {
    return { applied: [], tableExists: true, queryOk: false };
  }

  const byWhenMillis = new Map(manifest.entries.map((entry) => [entry.whenMillis, entry.id]));

  const applied: AppliedMigrationRecord[] = rows.map((row) => ({
    createdAtMillis: row.created_at,
    manifestId: byWhenMillis.get(row.created_at) ?? null,
  }));

  return { applied, tableExists: true, queryOk: true };
}
