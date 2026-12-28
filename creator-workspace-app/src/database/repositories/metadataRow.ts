import { eq } from 'drizzle-orm';
import { DATABASE_FORMAT_VERSION } from '../constants';
import type { AppDrizzleClient } from '../drizzleClient';
import { databaseMetadata } from '../schema';

/**
 * Infrastructure-only row shape — includes the canonical-single-row `id`, unlike the
 * domain-facing `DatabaseMetadataRecord` (see `../../domain/repositories/DatabaseMetadataRepository.ts`).
 * Used internally by `SqliteDatabaseMetadataRepository.ts` (which strips `id` before returning
 * through the domain interface) and by `metadataValidation.ts`/`schemaInfo.ts`, which operate at
 * the infrastructure level and legitimately need it.
 */
export interface DatabaseMetadataRow {
  readonly id: number;
  readonly schemaVersion: number;
  readonly databaseFormatVersion: number;
  readonly lastMigrationId: string | null;
  readonly createdAt: string;
  readonly updatedAt: string;
}

const METADATA_ROW_ID = 1;

function isMissingTableError(cause: unknown): boolean {
  const message = cause instanceof Error ? cause.message : String(cause);
  return /no such table/i.test(message);
}

/**
 * Never throws for a genuinely fresh database (the `database_metadata` table itself doesn't
 * exist yet until the first migration creates it) — that's a normal pre-migration state, not an
 * error, and callers (`evaluateDatabaseState()` in lifecycle.ts, run before any migration) must
 * be able to read "no row" here the same way they would once the table exists but is empty. Same
 * "typed absence instead of a raw driver exception" convention as
 * `migrations/migrationHistory.ts`'s `readMigrationHistory()`. Any other error still propagates.
 */
export function readMetadataRow(client: AppDrizzleClient): DatabaseMetadataRow | undefined {
  try {
    return client
      .select()
      .from(databaseMetadata)
      .where(eq(databaseMetadata.id, METADATA_ROW_ID))
      .limit(1)
      .get();
  } catch (cause) {
    if (isMissingTableError(cause)) return undefined;
    throw cause;
  }
}

/** Idempotent: inserts the seed row on first run, otherwise updates schemaVersion/lastMigrationId. */
export function upsertMetadataRow(
  client: AppDrizzleClient,
  params: { schemaVersion: number; lastMigrationId: string | null },
): void {
  const existing = readMetadataRow(client);

  if (!existing) {
    client
      .insert(databaseMetadata)
      .values({
        id: METADATA_ROW_ID,
        schemaVersion: params.schemaVersion,
        databaseFormatVersion: DATABASE_FORMAT_VERSION,
        lastMigrationId: params.lastMigrationId,
      })
      .run();
    return;
  }

  client
    .update(databaseMetadata)
    .set({
      schemaVersion: params.schemaVersion,
      lastMigrationId: params.lastMigrationId,
      updatedAt: new Date().toISOString(),
    })
    .where(eq(databaseMetadata.id, METADATA_ROW_ID))
    .run();
}
