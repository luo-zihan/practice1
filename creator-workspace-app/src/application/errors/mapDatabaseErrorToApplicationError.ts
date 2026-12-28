import { DatabaseError, type DatabaseErrorCode } from '@/database/errors';
import { ApplicationError, type ApplicationErrorCode } from './ApplicationError';

/**
 * The one deliberate, narrow exception to "application depends on infrastructure only through
 * an injected interface" (see ../README.md "Error Mapping"): this file imports the `DatabaseError`
 * *type/class* — never `expo-sqlite`, `drizzle-orm`, a repository implementation, or anything
 * that could run a query — purely to translate its shape at the boundary. This is the one place
 * in `application/` allowed to import from `@/database`; `tests/architecture/dependency-boundaries.test.ts`
 * still blocks `expo-sqlite`/`drizzle-orm` imports here.
 */
const CODE_MAP: Record<DatabaseErrorCode, ApplicationErrorCode> = {
  OPEN_FAILED: 'PERSISTENCE_ERROR',
  METADATA_CORRUPTED: 'PERSISTENCE_ERROR',
  INCOMPATIBLE_DATABASE: 'INCOMPATIBLE_DATABASE',
  MIGRATION_PREFLIGHT_FAILED: 'PERSISTENCE_ERROR',
  MIGRATION_FAILED: 'PERSISTENCE_ERROR',
  TRANSACTION_FAILED: 'PERSISTENCE_ERROR',
  HEALTH_CHECK_FAILED: 'PERSISTENCE_ERROR',
  // P5.6 — a constraint violation (duplicate insert, invalid FK reference) is a conflict from the
  // caller's point of view, distinct from every other persistence failure below.
  CONSTRAINT_VIOLATION: 'CONFLICT',
  PERSISTENCE_READ_FAILED: 'PERSISTENCE_ERROR',
  PERSISTENCE_WRITE_FAILED: 'PERSISTENCE_ERROR',
  PERSISTENCE_MAPPING_FAILED: 'PERSISTENCE_ERROR',
  UNKNOWN: 'UNKNOWN',
};

/**
 * Translates a `DatabaseError` into an `ApplicationError` a use case can put in a `Result`.
 * Reuses `DatabaseError.safeMessage` verbatim — it's already vetted to exclude raw SQL, the
 * database file path, and user content (see database/errors.ts), so there's nothing left to
 * strip. The original `DatabaseError` is kept as `cause` for development debugging only.
 */
export function mapDatabaseErrorToApplicationError(error: DatabaseError): ApplicationError {
  return new ApplicationError(CODE_MAP[error.code], error.safeMessage, error);
}

export function isDatabaseError(value: unknown): value is DatabaseError {
  return value instanceof DatabaseError;
}
