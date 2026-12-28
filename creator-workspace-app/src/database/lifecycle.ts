import type { SQLiteDatabase } from 'expo-sqlite';
import { logger } from '@/lib/logger/logger';
import { closeDatabase, getDatabase, openDatabase } from './client';
import { checkDatabaseCompatibility, type DatabaseCompatibilityResult } from './compatibility';
import { DATABASE_FORMAT_VERSION } from './constants';
import { getDrizzleClient, resetDrizzleClient, type AppDrizzleClient } from './drizzleClient';
import { toDatabaseError, type DatabaseError, type DatabaseErrorCode } from './errors';
import { checkDatabaseHealth, type DatabaseHealthResult } from './healthCheck';
import { validateDatabaseMetadata } from './metadataValidation';
import { readMigrationHistory } from './migrations/migrationHistory';
import { getMigrationManifest, validateMigrationManifest } from './migrations/migrationManifest';
import { getMigrationStatus } from './migrations/migrationStatus';
import { runMigrationPreflight } from './migrations/preflight';
import { runMigrations } from './migrations/runMigrations';
import type { MigrationStatus } from './migrations/types';
import { createSqliteDatabaseMetadataRepository } from './repositories/SqliteDatabaseMetadataRepository';

export type DatabaseLifecycleState = 'UNINITIALIZED' | 'INITIALIZING' | 'READY' | 'FAILED';

export interface DatabaseInitResult {
  readonly state: DatabaseLifecycleState;
  readonly health?: DatabaseHealthResult;
  readonly compatibility?: DatabaseCompatibilityResult;
  readonly error?: DatabaseError;
}

let state: DatabaseLifecycleState = 'UNINITIALIZED';
let inFlight: Promise<DatabaseInitResult> | null = null;
let lastResult: DatabaseInitResult | null = null;

function fail(code: DatabaseErrorCode, message: string): DatabaseInitResult {
  state = 'FAILED';
  const error = toDatabaseError(code, new Error(message));
  logger.error('Database initialization failed', code, error.safeMessage, message);
  return { state, error };
}

/** Stage: read manifest + history + metadata and classify status/compatibility/preflight. Reads only, no writes. */
function evaluateDatabaseState(drizzleClient: AppDrizzleClient, sqliteClient: SQLiteDatabase) {
  const manifest = getMigrationManifest();
  const manifestValidation = validateMigrationManifest(manifest);

  const history = readMigrationHistory(sqliteClient, manifest);
  const migrationStatus = getMigrationStatus(manifest, history);

  const metadataRow = createSqliteDatabaseMetadataRepository(drizzleClient, sqliteClient).get();
  const compatibility = checkDatabaseCompatibility({
    metadataDatabaseFormatVersion: metadataRow?.databaseFormatVersion ?? null,
    supportedDatabaseFormatVersion: DATABASE_FORMAT_VERSION,
    migrationStatus,
  });

  const preflight = runMigrationPreflight({ manifestValidation, compatibility, migrationStatus });

  return { migrationStatus, compatibility, preflight };
}

/** Stage: re-derive migration status straight from the database after (attempted) migration, for the metadata write. */
function recomputePostMigrationStatus(
  drizzleClient: AppDrizzleClient,
  sqliteClient: SQLiteDatabase,
): MigrationStatus {
  const manifest = getMigrationManifest();
  const history = readMigrationHistory(sqliteClient, manifest);
  return getMigrationStatus(manifest, history);
}

/**
 * Idempotent: 1) open SQLite (PRAGMA applied inside openDatabase) 2) init Drizzle 3) evaluate
 * compatibility/preflight from manifest + history + metadata (read-only) 4) if blocked, stop
 * safely — never migrate, reset, or clear data on an incompatible database (see
 * compatibility.ts) 5) if ready, run pending migrations 6) re-derive migration status from the
 * database itself (not from the preflight snapshot) and upsert metadata 7) validate the metadata
 * we just wrote 8) health check 9) mark READY. Concurrent callers share the same in-flight
 * promise so two overlapping calls never trigger a duplicate migration run. Once READY (or
 * FAILED), repeat calls return the cached result instead of re-running the whole sequence.
 */
async function runInitialization(): Promise<DatabaseInitResult> {
  state = 'INITIALIZING';

  try {
    const sqliteClient = openDatabase();
    const drizzleClient: AppDrizzleClient = getDrizzleClient(sqliteClient);

    const evaluated = evaluateDatabaseState(drizzleClient, sqliteClient);

    if (evaluated.preflight.kind === 'blocked') {
      const code: DatabaseErrorCode =
        evaluated.compatibility.kind === 'CORRUPTED'
          ? 'METADATA_CORRUPTED'
          : 'INCOMPATIBLE_DATABASE';
      const result = fail(code, evaluated.preflight.reason);
      return { ...result, compatibility: evaluated.compatibility };
    }

    if (evaluated.preflight.kind === 'failed') {
      return fail('MIGRATION_PREFLIGHT_FAILED', evaluated.preflight.reason);
    }

    if (evaluated.preflight.kind === 'ready') {
      const migrationResult = await runMigrations(drizzleClient, sqliteClient);
      if (migrationResult.status === 'failed') {
        state = 'FAILED';
        const error =
          migrationResult.error ??
          toDatabaseError('MIGRATION_FAILED', new Error('Migration failed with no error detail.'));
        logger.error('Database migration failed', error.code, error.safeMessage);
        return { state, error };
      }
    }

    // Re-derive from the database itself (not the pre-migration snapshot) so metadata always
    // reflects what's actually on disk, never what we merely intended to run.
    const postMigrationStatus = recomputePostMigrationStatus(drizzleClient, sqliteClient);
    if (postMigrationStatus.kind !== 'current') {
      return fail(
        'MIGRATION_FAILED',
        `Database did not converge to a current state after migration (status: ${postMigrationStatus.kind}).`,
      );
    }

    const metadataRepository = createSqliteDatabaseMetadataRepository(drizzleClient, sqliteClient);
    metadataRepository.upsertCanonical({
      schemaVersion: postMigrationStatus.appliedCount,
      lastMigrationId: postMigrationStatus.latestMigrationId,
    });

    const metadataRow = metadataRepository.get();
    const metadataValidation = validateDatabaseMetadata(metadataRow, {
      supportedDatabaseFormatVersion: DATABASE_FORMAT_VERSION,
      migrationStatus: postMigrationStatus,
    });
    if (!metadataValidation.valid) {
      return fail('METADATA_CORRUPTED', metadataValidation.reason);
    }

    const health = checkDatabaseHealth(drizzleClient, sqliteClient);
    if (health.status === 'failed') {
      state = 'FAILED';
      const error = toDatabaseError(
        'HEALTH_CHECK_FAILED',
        new Error(health.safeMessage ?? 'unknown'),
      );
      logger.error('Database health check failed after initialization', health.safeMessage);
      return { state, health, error };
    }

    state = 'READY';
    logger.debug('Database ready', { preflight: evaluated.preflight.kind, health: health.status });
    return { state, health, compatibility: { kind: 'COMPATIBLE_CURRENT' } };
  } catch (cause) {
    state = 'FAILED';
    const error = toDatabaseError('UNKNOWN', cause);
    logger.error('Database initialization failed', error.code, error.safeMessage);
    return { state, error };
  }
}

export function initializeDatabase(): Promise<DatabaseInitResult> {
  if (lastResult && (state === 'READY' || state === 'FAILED')) {
    return Promise.resolve(lastResult);
  }
  if (inFlight) return inFlight;

  inFlight = runInitialization().then((result) => {
    lastResult = result;
    inFlight = null;
    return result;
  });

  return inFlight;
}

export function getDatabaseLifecycleState(): DatabaseLifecycleState {
  return state;
}

/** Test/teardown only. */
export function resetDatabaseLifecycle(): void {
  closeDatabase();
  resetDrizzleClient();
  state = 'UNINITIALIZED';
  inFlight = null;
  lastResult = null;
}

export { getDatabase };
