import type { MigrationStatus } from './migrations/types';

/**
 * Distinct from `DatabaseHealthResult` (healthCheck.ts) on purpose — a database can be perfectly
 * healthy (queryable, metadata row present) and still be a newer-incompatible database this app
 * build must refuse to touch. Health asks "does the connection work?"; compatibility asks "is it
 * safe for this app build to write to this database at all?". Also the type future backup/restore
 * reuses — see backup/backupManifest.ts.
 */
export type DatabaseCompatibilityResult =
  | { readonly kind: 'COMPATIBLE_CURRENT' }
  | { readonly kind: 'COMPATIBLE_MIGRATION_REQUIRED'; readonly pendingCount: number }
  | { readonly kind: 'INCOMPATIBLE_NEWER_DATABASE'; readonly reason: string }
  | { readonly kind: 'INCOMPATIBLE_FORMAT'; readonly reason: string }
  | { readonly kind: 'CORRUPTED'; readonly reason: string }
  | { readonly kind: 'UNKNOWN'; readonly reason: string };

export interface CheckDatabaseCompatibilityParams {
  /** `database_metadata.databaseFormatVersion`, or null if the row doesn't exist. */
  readonly metadataDatabaseFormatVersion: number | null;
  /** The running app build's `DATABASE_FORMAT_VERSION`. */
  readonly supportedDatabaseFormatVersion: number;
  readonly migrationStatus: MigrationStatus;
}

/**
 * Never auto-downgrades or resets on a mismatch — every non-compatible branch here is a safe,
 * side-effect-free classification. What to actually DO about each result (block, run migration,
 * surface a "please update the app" message) is the caller's decision (see preflight.ts,
 * lifecycle.ts).
 */
export function checkDatabaseCompatibility({
  metadataDatabaseFormatVersion,
  supportedDatabaseFormatVersion,
  migrationStatus,
}: CheckDatabaseCompatibilityParams): DatabaseCompatibilityResult {
  if (metadataDatabaseFormatVersion === null) {
    const isFreshDatabase = migrationStatus.kind === 'behind' && migrationStatus.appliedCount === 0;
    if (isFreshDatabase) {
      return {
        kind: 'COMPATIBLE_MIGRATION_REQUIRED',
        pendingCount: migrationStatus.pendingIds.length,
      };
    }
    return {
      kind: 'CORRUPTED',
      reason: 'Database metadata row is missing but migration history is not empty.',
    };
  }

  if (metadataDatabaseFormatVersion !== supportedDatabaseFormatVersion) {
    return {
      kind: 'INCOMPATIBLE_FORMAT',
      reason: `Database format version ${metadataDatabaseFormatVersion} is not supported by this app build (supports ${supportedDatabaseFormatVersion}).`,
    };
  }

  switch (migrationStatus.kind) {
    case 'current':
      return { kind: 'COMPATIBLE_CURRENT' };
    case 'behind':
      return {
        kind: 'COMPATIBLE_MIGRATION_REQUIRED',
        pendingCount: migrationStatus.pendingIds.length,
      };
    case 'ahead':
      return {
        kind: 'INCOMPATIBLE_NEWER_DATABASE',
        reason: `Database contains ${migrationStatus.unknownAppliedCount} migration(s) this app build does not recognize.`,
      };
    case 'corrupted':
      return { kind: 'CORRUPTED', reason: migrationStatus.reason };
    case 'unknown':
      return { kind: 'UNKNOWN', reason: migrationStatus.reason };
  }
}
