import type { DatabaseCompatibilityResult } from '../compatibility';

/**
 * CONTRACT ONLY — NOT IMPLEMENTED. No backup file format, serialization, import, or restore
 * exists this milestone (see README section 9 / backup/README.md). This type exists purely so a
 * future backup feature has a stable shape to target, and so the fields future backup/restore
 * needs are on record now (schema/format versioning was designed with this in mind — see
 * compatibility.ts).
 */
export interface BackupManifest {
  /** Version of the backup FILE FORMAT itself — distinct from databaseFormatVersion/schemaVersion/appVersion. */
  readonly backupFormatVersion: number;
  readonly databaseFormatVersion: number;
  readonly schemaVersion: number;
  /** ISO 8601 timestamp of when the backup was produced. */
  readonly createdAt: string;
  /** APP_VERSION (constants.ts) of the app build that produced the backup. */
  readonly appVersion: string;
  /** Row counts per business table at backup time — e.g. { contentPlan: 12 }. Empty until business tables exist. */
  readonly entityCounts: Readonly<Record<string, number>>;
  /** Integrity checksum of the backup payload (algorithm to be decided when implementation starts). */
  readonly checksum: string;
  /** Whether a database restoring THIS backup would be compatible with the app doing the restoring. */
  readonly compatibility: DatabaseCompatibilityResult['kind'];
}
