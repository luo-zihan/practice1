import type { DatabaseCompatibilityResult } from '../compatibility';
import type {
  MigrationManifestValidationResult,
  MigrationPreflightResult,
  MigrationStatus,
} from './types';

export interface RunMigrationPreflightParams {
  readonly manifestValidation: MigrationManifestValidationResult;
  readonly compatibility: DatabaseCompatibilityResult;
  readonly migrationStatus: MigrationStatus;
}

/**
 * Pure decision function — deliberately takes already-computed results (manifest validation,
 * compatibility, migration status) rather than touching the database itself. The actual reads
 * (open DB, read metadata, read migration history) happen in `lifecycle.ts`, which catches any
 * I/O failure into a `failed` result before this function ever runs. Keeping this pure makes
 * every branch testable without a real SQLite connection — see
 * tests/unit/database/preflight.test.ts.
 *
 * Never throws as its only control flow: every outcome (ready/no-op/blocked/failed) is a typed
 * result the caller must explicitly branch on.
 */
export function runMigrationPreflight({
  manifestValidation,
  compatibility,
  migrationStatus,
}: RunMigrationPreflightParams): MigrationPreflightResult {
  if (!manifestValidation.valid) {
    return {
      kind: 'failed',
      reason: `Migration manifest is invalid: ${manifestValidation.issues.join('; ')}`,
    };
  }

  switch (compatibility.kind) {
    case 'COMPATIBLE_CURRENT':
      return { kind: 'no-op' };

    case 'COMPATIBLE_MIGRATION_REQUIRED': {
      const pendingIds = migrationStatus.kind === 'behind' ? migrationStatus.pendingIds : [];
      return { kind: 'ready', pendingIds };
    }

    case 'INCOMPATIBLE_NEWER_DATABASE':
    case 'INCOMPATIBLE_FORMAT':
    case 'CORRUPTED':
      return { kind: 'blocked', reason: compatibility.reason };

    case 'UNKNOWN':
      return { kind: 'blocked', reason: compatibility.reason };
  }
}
