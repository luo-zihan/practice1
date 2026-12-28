import type { MigrationHistory, MigrationManifest, MigrationStatus } from './types';

/**
 * Compares what this app build expects (`manifest`) against what's actually been applied to the
 * database file (`history`) and classifies the result. Never a boolean — see README "Typed
 * Results". Distinguishes:
 *
 * - `corrupted`: tracking table exists but is unreadable, or the applied sequence doesn't match
 *   manifest order (metadata/history mismatch).
 * - `ahead`: history contains applied migrations this manifest doesn't recognize — the database
 *   was written by a newer app build. Must NOT be treated as `behind` (that would trigger
 *   destructive re-migration against a database that's already further along).
 * - `behind`: a prefix of the manifest has been applied; the rest are pending.
 * - `current`: exactly the manifest, in order, has been applied.
 */
export function getMigrationStatus(
  manifest: MigrationManifest,
  history: MigrationHistory,
): MigrationStatus {
  if (history.tableExists && !history.queryOk) {
    return { kind: 'corrupted', reason: 'Migration tracking table exists but could not be read.' };
  }

  if (!history.tableExists) {
    if (manifest.entries.length === 0) {
      return { kind: 'current', appliedCount: 0, latestMigrationId: null };
    }
    return {
      kind: 'behind',
      appliedCount: 0,
      pendingIds: manifest.entries.map((entry) => entry.id),
    };
  }

  const unknownAppliedCount = history.applied.filter((record) => record.manifestId === null).length;
  if (unknownAppliedCount > 0) {
    return { kind: 'ahead', unknownAppliedCount };
  }

  const appliedIds = history.applied.map((record) => record.manifestId as string);
  const manifestIds = manifest.entries.map((entry) => entry.id);
  const expectedPrefix = manifestIds.slice(0, appliedIds.length);

  const isCleanPrefix = appliedIds.every((id, index) => id === expectedPrefix[index]);
  if (!isCleanPrefix) {
    return {
      kind: 'corrupted',
      reason: 'Applied migration sequence does not match the manifest order.',
    };
  }

  if (appliedIds.length === manifestIds.length) {
    return {
      kind: 'current',
      appliedCount: appliedIds.length,
      latestMigrationId: appliedIds[appliedIds.length - 1] ?? null,
    };
  }

  return {
    kind: 'behind',
    appliedCount: appliedIds.length,
    pendingIds: manifestIds.slice(appliedIds.length),
  };
}
