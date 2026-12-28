import { ApplicationError } from './ApplicationError';
import {
  isDomainValidationError,
  mapDomainErrorToApplicationError,
} from './mapDomainErrorToApplicationError';
import {
  isDatabaseError,
  mapDatabaseErrorToApplicationError,
} from './mapDatabaseErrorToApplicationError';

/**
 * P5.7 — the single place a business use case's outer `try/catch` funnels an unknown thrown
 * value through, so no individual use case repeats this dispatch (see ../README.md "Domain Error
 * Mapping"). Order matters:
 *
 * 1. Already an `ApplicationError` (e.g. thrown by `SqliteUnitOfWork.run()` on a nested-transaction
 *    attempt) — returned as-is, never re-wrapped.
 * 2. `DomainValidationError` (a factory/mutation rejecting bad input or an illegal state
 *    transition) — mapped via `mapDomainErrorToApplicationError`.
 * 3. `DatabaseError` (the real SQLite repository implementation) — mapped via
 *    `mapDatabaseErrorToApplicationError`.
 * 4. Anything else (e.g. a Fake repository's plain `Error('Duplicate id: ...')` on a colliding
 *    insert) — a use case has already validated every business precondition by the time it
 *    writes, so reaching here means the write itself failed unexpectedly; mapped to
 *    `PERSISTENCE_ERROR` rather than `UNKNOWN`, since it happened while persisting, not while
 *    interpreting the request.
 */
export function toApplicationError(cause: unknown): ApplicationError {
  if (cause instanceof ApplicationError) return cause;
  if (isDomainValidationError(cause)) return mapDomainErrorToApplicationError(cause);
  if (isDatabaseError(cause)) return mapDatabaseErrorToApplicationError(cause);
  return new ApplicationError('PERSISTENCE_ERROR', 'The operation could not be completed.', cause);
}
