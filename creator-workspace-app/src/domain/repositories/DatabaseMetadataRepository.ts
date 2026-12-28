/**
 * The single infrastructure-level record this milestone's persistence contract covers. No `id`
 * field — the canonical-single-row invariant is an infrastructure detail (see
 * database/repositories/metadataRow.ts), not something a domain-facing interface should expose.
 */
export interface DatabaseMetadataRecord {
  readonly schemaVersion: number;
  readonly databaseFormatVersion: number;
  readonly lastMigrationId: string | null;
  readonly createdAt: string;
  readonly updatedAt: string;
}

/**
 * Mirrors `database/healthCheck.ts`'s `DatabaseHealthStatus` structurally, WITHOUT importing it.
 * Domain must never import `database/` (see ../README.md) — TypeScript's structural typing means
 * the infrastructure implementation's richer type is still assignable here without either side
 * importing the other.
 */
export type DatabaseHealthStatusValue = 'healthy' | 'degraded' | 'failed';

/** Mirrors `database/compatibility.ts`'s `DatabaseCompatibilityResult['kind']` structurally — same reasoning as above. */
export type DatabaseCompatibilityKind =
  | 'COMPATIBLE_CURRENT'
  | 'COMPATIBLE_MIGRATION_REQUIRED'
  | 'INCOMPATIBLE_NEWER_DATABASE'
  | 'INCOMPATIBLE_FORMAT'
  | 'CORRUPTED'
  | 'UNKNOWN';

export interface DatabaseStatusSnapshot {
  readonly health: DatabaseHealthStatusValue;
  readonly compatibility: DatabaseCompatibilityKind;
  readonly schemaVersion: number | null;
  readonly databaseFormatVersion: number | null;
}

/**
 * Domain persistence contract for the single canonical database metadata record — the one
 * infrastructure-level example this milestone builds (see ../README.md). Method vocabulary is
 * domain-shaped (`get`/`upsertCanonical`/`getStatus`), not SQL-shaped
 * (`selectMetadataTable`/`runRawSql`) — see ../README.md "Method Naming".
 *
 * `getStatus()` is a read-only diagnostic projection (health + compatibility + version numbers),
 * not persisted state — it exists on this interface instead of a separate `DatabaseStatusService`
 * because there is exactly one implementation-worthy data source for it (this same metadata
 * record plus infrastructure-computed health/compatibility); see ../README.md "Why no
 * DatabaseStatusService".
 */
export interface DatabaseMetadataRepository {
  get(): DatabaseMetadataRecord | undefined;
  /** Idempotent upsert of the single canonical row — see ../README.md "Save Semantics" for why this is `upsertCanonical`, not a generic `save()`. */
  upsertCanonical(params: { schemaVersion: number; lastMigrationId: string | null }): void;
  getStatus(): DatabaseStatusSnapshot;
}
