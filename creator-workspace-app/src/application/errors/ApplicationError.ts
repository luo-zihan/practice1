export type ApplicationErrorCode =
  | 'VALIDATION_ERROR'
  | 'NOT_FOUND'
  | 'CONFLICT'
  | 'PERSISTENCE_ERROR'
  | 'INCOMPATIBLE_DATABASE'
  | 'OPERATION_FAILED'
  // P5.7 — business use case codes. See ../README.md "Error Mapping" and
  // mapDomainErrorToApplicationError.ts.
  | 'OWNERSHIP_MISMATCH'
  | 'ENTITY_DELETED'
  | 'ENTITY_ARCHIVED'
  | 'INVALID_STATE_TRANSITION'
  | 'PRECONDITION_NOT_MET'
  | 'PRECONDITION_UNAVAILABLE'
  | 'UNKNOWN';

/**
 * Typed application-boundary error — mirrors `DatabaseError` (src/database/errors.ts) on
 * purpose, same reasoning: `safeMessage` is what's allowed to reach UI/logs, `cause` keeps the
 * original error (which may itself be a `DatabaseError`, or a raw driver error) for development
 * debugging only. Infrastructure errors never reach a use case caller directly — see
 * mapDatabaseErrorToApplicationError.ts.
 */
export class ApplicationError extends Error {
  readonly code: ApplicationErrorCode;
  readonly safeMessage: string;
  override readonly cause?: unknown;

  constructor(code: ApplicationErrorCode, safeMessage: string, cause?: unknown) {
    super(safeMessage);
    this.name = 'ApplicationError';
    this.code = code;
    this.safeMessage = safeMessage;
    this.cause = cause;
  }
}
