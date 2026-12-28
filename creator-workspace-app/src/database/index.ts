export { closeDatabase, getDatabase, openDatabase } from './client';
export {
  checkDatabaseCompatibility,
  type CheckDatabaseCompatibilityParams,
  type DatabaseCompatibilityResult,
} from './compatibility';
export { APP_VERSION, DATABASE_FILE_NAME, DATABASE_FORMAT_VERSION } from './constants';
export { createDrizzleClient, getDrizzleClient, resetDrizzleClient } from './drizzleClient';
export type { AppDrizzleClient } from './drizzleClient';
export { DatabaseError, toDatabaseError } from './errors';
export type { DatabaseErrorCode } from './errors';
export { checkDatabaseHealth } from './healthCheck';
export type { DatabaseHealthResult, DatabaseHealthStatus } from './healthCheck';
export { getDatabaseLifecycleState, initializeDatabase, resetDatabaseLifecycle } from './lifecycle';
export type { DatabaseInitResult, DatabaseLifecycleState } from './lifecycle';
export {
  validateDatabaseMetadata,
  type DatabaseMetadataValidationResult,
  type ValidateDatabaseMetadataContext,
} from './metadataValidation';
export { readMigrationHistory } from './migrations/migrationHistory';
export {
  buildMigrationManifest,
  getMigrationManifest,
  validateMigrationManifest,
} from './migrations/migrationManifest';
export { MIGRATION_RISK_REGISTRY } from './migrations/migrationRiskRegistry';
export { getMigrationStatus } from './migrations/migrationStatus';
export { runMigrationPreflight } from './migrations/preflight';
export { runMigrations } from './migrations/runMigrations';
export type {
  MigrationExecutionResult,
  MigrationExecutionStatus,
} from './migrations/runMigrations';
export type {
  AppliedMigrationRecord,
  MigrationHistory,
  MigrationManifest,
  MigrationManifestEntry,
  MigrationManifestValidationResult,
  MigrationPreflightResult,
  MigrationRiskLevel,
  MigrationStatus,
} from './migrations/types';
export { readMetadataRow, upsertMetadataRow } from './repositories/metadataRow';
export type { DatabaseMetadataRow } from './repositories/metadataRow';
export { createSqliteDatabaseMetadataRepository } from './repositories/SqliteDatabaseMetadataRepository';
export { createSqliteUnitOfWork } from './unitOfWork/SqliteUnitOfWork';
export { getDatabaseSchemaInfo } from './schemaInfo';
export type { DatabaseSchemaInfo } from './schemaInfo';
export { databaseMetadata } from './schema';
export { runInTransaction } from './transaction';
