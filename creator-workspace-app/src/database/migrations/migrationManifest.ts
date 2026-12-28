import journal from '../../../drizzle/meta/_journal.json';
import { MIGRATION_RISK_REGISTRY } from './migrationRiskRegistry';
import type {
  MigrationManifest,
  MigrationManifestEntry,
  MigrationManifestValidationResult,
} from './types';

interface JournalEntry {
  readonly idx: number;
  readonly tag: string;
  readonly when: number;
}

interface JournalShape {
  readonly entries: readonly JournalEntry[];
}

/**
 * Pure builder — takes the journal shape and risk registry as plain data so it's testable
 * without depending on the actual generated `drizzle/meta/_journal.json`. `getMigrationManifest()`
 * below is the production entry point that supplies the real journal.
 */
export function buildMigrationManifest(
  journalData: JournalShape,
  riskRegistry: Readonly<Record<string, string>>,
): MigrationManifest {
  const entries: MigrationManifestEntry[] = journalData.entries
    .map((entry) => ({
      id: entry.tag,
      order: entry.idx,
      whenMillis: entry.when,
      risk: (riskRegistry[entry.tag] as MigrationManifestEntry['risk']) ?? null,
    }))
    .sort((a, b) => a.order - b.order);

  return { entries };
}

/** Manifest built from the real drizzle-kit-generated journal — this is what production code uses. */
export function getMigrationManifest(): MigrationManifest {
  return buildMigrationManifest(journal, MIGRATION_RISK_REGISTRY);
}

/**
 * Checks the manifest is internally consistent, per README "Migration Sequence Integrity":
 * no duplicate id, no duplicate order, order is a gap-free 0-based sequence, and every entry
 * has a risk classification. Does NOT check against the database — that's `preflight.ts`.
 */
export function validateMigrationManifest(
  manifest: MigrationManifest,
): MigrationManifestValidationResult {
  const issues: string[] = [];

  const ids = manifest.entries.map((entry) => entry.id);
  const duplicateIds = ids.filter((id, index) => ids.indexOf(id) !== index);
  if (duplicateIds.length > 0) {
    issues.push(`Duplicate migration id(s): ${Array.from(new Set(duplicateIds)).join(', ')}`);
  }

  const orders = manifest.entries.map((entry) => entry.order);
  const duplicateOrders = orders.filter((order, index) => orders.indexOf(order) !== index);
  if (duplicateOrders.length > 0) {
    issues.push(`Duplicate migration order(s): ${Array.from(new Set(duplicateOrders)).join(', ')}`);
  }

  const sortedOrders = [...new Set(orders)].sort((a, b) => a - b);
  for (let expected = 0; expected < sortedOrders.length; expected += 1) {
    if (sortedOrders[expected] !== expected) {
      issues.push(
        `Migration order sequence has a gap or does not start at 0: [${sortedOrders.join(', ')}]`,
      );
      break;
    }
  }

  const unclassified = manifest.entries.filter((entry) => entry.risk === null).map((e) => e.id);
  if (unclassified.length > 0) {
    issues.push(`Missing risk classification for: ${unclassified.join(', ')}`);
  }

  return { valid: issues.length === 0, issues };
}
