export type DatabaseErrorCode =
  | 'OPEN_FAILED'
  | 'METADATA_CORRUPTED'
  | 'INCOMPATIBLE_DATABASE'
  | 'MIGRATION_PREFLIGHT_FAILED'
  | 'MIGRATION_FAILED'
  | 'TRANSACTION_FAILED'
  | 'HEALTH_CHECK_FAILED'
  // P5.6 — repository-layer failures. Deliberately more specific than reusing TRANSACTION_FAILED
  // for every write failure: a UNIQUE/FOREIGN KEY violation on insert (CONSTRAINT_VIOLATION) is a
  // different situation for a caller to handle than a read failing to execute at all
  // (PERSISTENCE_READ_FAILED) or a row failing mapper validation after a successful read
  // (PERSISTENCE_MAPPING_FAILED, wrapping a PersistenceMappingError — see
  // database/mappers/errors.ts).
  | 'CONSTRAINT_VIOLATION'
  | 'PERSISTENCE_READ_FAILED'
  | 'PERSISTENCE_WRITE_FAILED'
  | 'PERSISTENCE_MAPPING_FAILED'
  | 'UNKNOWN';

/**
 * Typed database error. `safeMessage` is what's allowed to reach UI/logs in production — it
 * never contains raw SQL or the underlying driver's stack trace. `cause` keeps the original
 * error for development logging / debugging only.
 */
export class DatabaseError extends Error {
  readonly code: DatabaseErrorCode;
  readonly safeMessage: string;
  override readonly cause?: unknown;

  constructor(code: DatabaseErrorCode, safeMessage: string, cause?: unknown) {
    super(safeMessage);
    this.name = 'DatabaseError';
    this.code = code;
    this.safeMessage = safeMessage;
    this.cause = cause;
  }
}

const SAFE_MESSAGE_BY_CODE: Record<DatabaseErrorCode, string> = {
  OPEN_FAILED: 'Could not open the local database.',
  METADATA_CORRUPTED: 'The local database metadata is missing or inconsistent.',
  INCOMPATIBLE_DATABASE: 'This local database is not compatible with the current app version.',
  MIGRATION_PREFLIGHT_FAILED: 'The local database could not be safely prepared for an update.',
  MIGRATION_FAILED: 'Could not update the local database to the latest version.',
  TRANSACTION_FAILED: 'A database operation could not be completed and was rolled back.',
  HEALTH_CHECK_FAILED: 'The local database is not responding correctly.',
  CONSTRAINT_VIOLATION: 'This operation conflicts with existing local data.',
  PERSISTENCE_READ_FAILED: 'Could not read from the local database.',
  PERSISTENCE_WRITE_FAILED: 'Could not write to the local database.',
  PERSISTENCE_MAPPING_FAILED: 'The local database returned data in an unexpected shape.',
  UNKNOWN: 'An unexpected database error occurred.',
};

export function toDatabaseError(code: DatabaseErrorCode, cause: unknown): DatabaseError {
  if (cause instanceof DatabaseError) return cause;
  return new DatabaseError(code, SAFE_MESSAGE_BY_CODE[code], cause);
}
