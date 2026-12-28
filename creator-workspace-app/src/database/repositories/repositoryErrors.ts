import { toDatabaseError, type DatabaseError } from '../errors';

/** Matches SQLite's own constraint-violation wording (UNIQUE/FOREIGN KEY/CHECK/NOT NULL) — same detection style as `mappers/errors.ts`/`repositories/metadataRow.ts`'s `isMissingTableError()`. */
function isConstraintViolation(cause: unknown): boolean {
  const message = cause instanceof Error ? cause.message : String(cause);
  return /(UNIQUE|FOREIGN KEY|CHECK|NOT NULL) constraint failed/i.test(message);
}

/** Every business repository's `insert()`/`update()` funnels a caught driver error through this — a constraint violation (duplicate id, invalid FK reference, a CHECK failure) is `CONSTRAINT_VIOLATION`; anything else is `PERSISTENCE_WRITE_FAILED`. Never `INSERT OR REPLACE`s around a violation — see `../README.md` "Insert / Update Semantics". */
export function wrapWriteError(cause: unknown): DatabaseError {
  if (isConstraintViolation(cause)) return toDatabaseError('CONSTRAINT_VIOLATION', cause);
  return toDatabaseError('PERSISTENCE_WRITE_FAILED', cause);
}

/** Every business repository's `getById()`/`list*()` funnels a caught driver error (not a `PersistenceMappingError` — those propagate as-is, see `../README.md` "Mapper Failures") through this. */
export function wrapReadError(cause: unknown): DatabaseError {
  return toDatabaseError('PERSISTENCE_READ_FAILED', cause);
}
