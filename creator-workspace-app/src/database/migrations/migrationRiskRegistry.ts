import type { MigrationRiskLevel } from './types';

/**
 * Hand-maintained risk classification, keyed by migration id (the drizzle-kit tag). Risk can't
 * be reliably auto-derived from SQL text (a `CREATE TABLE` might be introducing a genuinely new
 * table, or might be step 1 of a destructive rename-and-drop sequence), so this is a deliberate
 * human judgment call recorded alongside each migration — not generated.
 *
 * `migrationManifest.ts` requires every journal entry to have an entry here (missing = manifest
 * validation failure, not a silent default) so this registry can never silently drift out of
 * sync with the actual migration history.
 *
 * Add one line here in the same commit as every `drizzle-kit generate`.
 */
export const MIGRATION_RISK_REGISTRY: Readonly<Record<string, MigrationRiskLevel>> = {
  '0000_initial_metadata': 'SAFE',
  // P5.5: first business schema batch (creator/discovery/content). Purely additive — 8 new
  // tables, indexes, and CHECK constraints; no existing table/column is touched, so this cannot
  // lose or transform any data already in an installed database.
  '0001_business_core': 'SAFE',
};
