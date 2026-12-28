import type { SQLiteDatabase } from 'expo-sqlite';
import { checkDatabaseCompatibility, type DatabaseCompatibilityResult } from './compatibility';
import { DATABASE_FORMAT_VERSION } from './constants';
import type { AppDrizzleClient } from './drizzleClient';
import { checkDatabaseHealth, type DatabaseHealthStatus } from './healthCheck';
import { readMigrationHistory } from './migrations/migrationHistory';
import { getMigrationManifest } from './migrations/migrationManifest';
import { getMigrationStatus } from './migrations/migrationStatus';
import { readMetadataRow } from './repositories/metadataRow';

export interface DatabaseSchemaInfo {
  readonly schemaVersion: number | null;
  readonly databaseFormatVersion: number | null;
  readonly latestMigrationId: string | null;
  readonly migrationCount: number;
  readonly foreignKeysEnabled: boolean;
  readonly health: DatabaseHealthStatus;
  readonly compatibility: DatabaseCompatibilityResult['kind'];
}

/**
 * Development/diagnostics snapshot only — never exposes future user/business content, only
 * infrastructure state. Not wired into any production UI this milestone; intended for the same
 * kind of `adb logcat`-observed dev verification `testing/runDatabaseIntegrationVerification.ts`
 * already does (see README "Testing Strategy").
 */
export function getDatabaseSchemaInfo(
  drizzleClient: AppDrizzleClient,
  sqliteClient: SQLiteDatabase,
): DatabaseSchemaInfo {
  const manifest = getMigrationManifest();
  const history = readMigrationHistory(sqliteClient, manifest);
  const migrationStatus = getMigrationStatus(manifest, history);

  const metadataRow = readMetadataRow(drizzleClient);

  const compatibility = checkDatabaseCompatibility({
    metadataDatabaseFormatVersion: metadataRow?.databaseFormatVersion ?? null,
    supportedDatabaseFormatVersion: DATABASE_FORMAT_VERSION,
    migrationStatus,
  });

  const health = checkDatabaseHealth(drizzleClient, sqliteClient);

  const foreignKeysRow = sqliteClient.getFirstSync<{ foreign_keys: number }>('PRAGMA foreign_keys');

  const migrationCount =
    migrationStatus.kind === 'current' || migrationStatus.kind === 'behind'
      ? migrationStatus.appliedCount
      : history.applied.length;

  return {
    schemaVersion: metadataRow?.schemaVersion ?? null,
    databaseFormatVersion: metadataRow?.databaseFormatVersion ?? null,
    latestMigrationId: metadataRow?.lastMigrationId ?? null,
    migrationCount,
    foreignKeysEnabled: foreignKeysRow?.foreign_keys === 1,
    health: health.status,
    compatibility: compatibility.kind,
  };
}
