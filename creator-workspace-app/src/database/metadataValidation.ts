import type { DatabaseMetadataRecord } from '@/domain/repositories/DatabaseMetadataRepository';
import type { MigrationStatus } from './migrations/types';

export type DatabaseMetadataValidationResult =
  { readonly valid: true } | { readonly valid: false; readonly reason: string };

export interface ValidateDatabaseMetadataContext {
  readonly supportedDatabaseFormatVersion: number;
  readonly migrationStatus: MigrationStatus;
}

function isValidTimestamp(value: string): boolean {
  return !Number.isNaN(Date.parse(value));
}

/**
 * Validates the shape/internal consistency of a single `database_metadata` row. Does NOT decide
 * what to do about an invalid result (repair, reset, block) — that's out of scope this
 * milestone (see README "Metadata Integrity": report CORRUPTED, no repair UI). Cross-checks
 * `schemaVersion` against the independently-computed `migrationStatus.appliedCount` so a
 * hand-edited or corrupted row can't silently claim to be further along than the migration
 * history actually shows.
 */
export function validateDatabaseMetadata(
  row: DatabaseMetadataRecord | undefined,
  context: ValidateDatabaseMetadataContext,
): DatabaseMetadataValidationResult {
  if (!row) {
    return { valid: false, reason: 'Database metadata row is missing.' };
  }

  if (!Number.isInteger(row.databaseFormatVersion) || row.databaseFormatVersion <= 0) {
    return { valid: false, reason: 'databaseFormatVersion is not a positive integer.' };
  }

  if (!Number.isInteger(row.schemaVersion) || row.schemaVersion < 0) {
    return { valid: false, reason: 'schemaVersion is not a non-negative integer.' };
  }

  if (row.databaseFormatVersion > context.supportedDatabaseFormatVersion) {
    return {
      valid: false,
      reason: `databaseFormatVersion (${row.databaseFormatVersion}) is newer than this app build supports (${context.supportedDatabaseFormatVersion}).`,
    };
  }

  if (!isValidTimestamp(row.createdAt)) {
    return { valid: false, reason: 'createdAt is not a valid timestamp.' };
  }

  if (!isValidTimestamp(row.updatedAt)) {
    return { valid: false, reason: 'updatedAt is not a valid timestamp.' };
  }

  const { migrationStatus } = context;
  if (migrationStatus.kind === 'current' || migrationStatus.kind === 'behind') {
    if (row.schemaVersion !== migrationStatus.appliedCount) {
      return {
        valid: false,
        reason: `schemaVersion (${row.schemaVersion}) does not match applied migration count (${migrationStatus.appliedCount}).`,
      };
    }
  }

  if (
    migrationStatus.kind === 'current' &&
    row.lastMigrationId !== migrationStatus.latestMigrationId
  ) {
    return {
      valid: false,
      reason: `lastMigrationId ("${row.lastMigrationId}") does not match the latest applied migration ("${migrationStatus.latestMigrationId}").`,
    };
  }

  return { valid: true };
}
