import { eq } from 'drizzle-orm';
import type { SQLiteDatabase } from 'expo-sqlite';
import { DATABASE_FORMAT_VERSION } from './constants';
import type { AppDrizzleClient } from './drizzleClient';
import { toDatabaseError } from './errors';
import { databaseMetadata } from './schema';

export type DatabaseHealthStatus = 'healthy' | 'degraded' | 'failed';

export interface DatabaseHealthResult {
  readonly status: DatabaseHealthStatus;
  readonly schemaVersion: number | null;
  readonly databaseFormatVersion: number | null;
  readonly migrationVersion: string | null;
  readonly safeMessage?: string;
}

function toFailedResult(safeMessage: string): DatabaseHealthResult {
  return {
    status: 'failed',
    schemaVersion: null,
    databaseFormatVersion: null,
    migrationVersion: null,
    safeMessage,
  };
}

/**
 * Checks: database is open and can run a basic SELECT; the `database_metadata` row is readable;
 * migration tracking (`__drizzle_migrations`) is readable. Never returns a bare boolean — always
 * a typed result, and never surfaces a raw SQLite stack trace (see DatabaseError.safeMessage).
 */
export function checkDatabaseHealth(
  drizzleClient: AppDrizzleClient,
  sqliteClient: SQLiteDatabase,
): DatabaseHealthResult {
  let basicSelectOk: boolean;
  try {
    sqliteClient.getFirstSync('SELECT 1');
    basicSelectOk = true;
  } catch (cause) {
    return toFailedResult(toDatabaseError('HEALTH_CHECK_FAILED', cause).safeMessage);
  }

  if (!basicSelectOk) {
    return toFailedResult('Basic query did not succeed.');
  }

  let metadataRow:
    | { schemaVersion: number; databaseFormatVersion: number; lastMigrationId: string | null }
    | undefined;
  try {
    [metadataRow] = drizzleClient
      .select()
      .from(databaseMetadata)
      .where(eq(databaseMetadata.id, 1))
      .limit(1)
      .all();
  } catch (cause) {
    return toFailedResult(toDatabaseError('HEALTH_CHECK_FAILED', cause).safeMessage);
  }

  let migrationTrackingReadable: boolean;
  try {
    const migrationsTable = sqliteClient.getFirstSync(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name = '__drizzle_migrations'",
    );
    migrationTrackingReadable = migrationsTable != null;
  } catch {
    migrationTrackingReadable = false;
  }

  if (!metadataRow) {
    return {
      status: 'degraded',
      schemaVersion: null,
      databaseFormatVersion: null,
      migrationVersion: null,
      safeMessage: 'Database metadata row is missing.',
    };
  }

  if (!migrationTrackingReadable || metadataRow.databaseFormatVersion !== DATABASE_FORMAT_VERSION) {
    return {
      status: 'degraded',
      schemaVersion: metadataRow.schemaVersion,
      databaseFormatVersion: metadataRow.databaseFormatVersion,
      migrationVersion: metadataRow.lastMigrationId,
      safeMessage: 'Migration tracking or format version looks unexpected.',
    };
  }

  return {
    status: 'healthy',
    schemaVersion: metadataRow.schemaVersion,
    databaseFormatVersion: metadataRow.databaseFormatVersion,
    migrationVersion: metadataRow.lastMigrationId,
  };
}
