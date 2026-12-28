/**
 * Shared migration types. Kept in one file (not one-file-per-type) because they're small and
 * always consumed together by manifest/history/status/preflight — see README "Migration
 * Lifecycle" for how these compose.
 */

/**
 * SAFE: additive, non-destructive (new table, nullable column, index, ...).
 * DATA_TRANSFORM: rewrites existing data but does not delete it.
 * DESTRUCTIVE: drops columns/tables or otherwise loses data irreversibly.
 *
 * This milestone's manifest must be 100% SAFE — enforced by
 * `tests/unit/database/migrationManifest.test.ts`, not by this type itself (a type can't stop
 * someone from writing `'DESTRUCTIVE'` in the registry).
 */
export type MigrationRiskLevel = 'SAFE' | 'DATA_TRANSFORM' | 'DESTRUCTIVE';

/** One migration, merged from the drizzle-kit-generated journal + the hand-maintained risk registry. */
export interface MigrationManifestEntry {
  /** Stable unique id — the drizzle-kit tag, e.g. "0000_initial_metadata". */
  readonly id: string;
  /** Execution order, from the journal's `idx`. Zero-based, must be gap-free and unique. */
  readonly order: number;
  /**
   * The journal's `when` (millis). This is the ONLY value drizzle's own expo-sqlite migrator
   * persists per applied migration (as `__drizzle_migrations.created_at`) — it's what
   * `migrationHistory.ts` correlates applied rows back to manifest entries with, since the
   * expo-sqlite migrator never computes a `hash` (see runMigrations.ts).
   */
  readonly whenMillis: number;
  /** null means the risk registry has no entry for this id — a manifest validation failure. */
  readonly risk: MigrationRiskLevel | null;
}

export interface MigrationManifest {
  /** Ordered by `order` ascending. */
  readonly entries: readonly MigrationManifestEntry[];
}

export interface MigrationManifestValidationResult {
  readonly valid: boolean;
  readonly issues: readonly string[];
}

/** One row read back from `__drizzle_migrations`, correlated (or not) to a manifest entry. */
export interface AppliedMigrationRecord {
  readonly createdAtMillis: number;
  /** null when no manifest entry has this `whenMillis` — an "unknown applied migration". */
  readonly manifestId: string | null;
}

export interface MigrationHistory {
  readonly applied: readonly AppliedMigrationRecord[];
  /** False on a fresh database that has never run a migration — expected, not an error. */
  readonly tableExists: boolean;
  /** False when the table exists but querying it failed — a corruption signal, unlike `tableExists: false`. */
  readonly queryOk: boolean;
}

/**
 * Compares the migration manifest (what this app build expects) against the migration history
 * (what's actually been applied to this database file). Never a bare boolean — see
 * ARCHITECTURE.md "no stringly-typed / boolean-soup status" rule.
 */
export type MigrationStatus =
  | {
      readonly kind: 'current';
      readonly appliedCount: number;
      readonly latestMigrationId: string | null;
    }
  | {
      readonly kind: 'behind';
      readonly appliedCount: number;
      readonly pendingIds: readonly string[];
    }
  | {
      readonly kind: 'ahead';
      /** Applied migration ids/timestamps this build's manifest does not recognize. */
      readonly unknownAppliedCount: number;
    }
  | {
      readonly kind: 'corrupted';
      readonly reason: string;
    }
  | {
      readonly kind: 'unknown';
      readonly reason: string;
    };

export type MigrationPreflightResult =
  | { readonly kind: 'ready'; readonly pendingIds: readonly string[] }
  | { readonly kind: 'no-op' }
  | { readonly kind: 'blocked'; readonly reason: string }
  | { readonly kind: 'failed'; readonly reason: string };
