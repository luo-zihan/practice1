/**
 * Typed failure for `fromPersistence`-direction mapping (row -> domain entity). Every mapper
 * wraps whatever the underlying `rehydrate*()` throws (almost always `DomainValidationError`,
 * but never assumed to be *only* that) in this instead of letting it escape raw — see
 * `mappers/README.md` "Invalid Row Handling". Never expose `DomainValidationError` (an
 * internal domain type) directly to UI/application callers from a persistence boundary.
 */
export type PersistenceMappingErrorCode = 'INVALID_ROW';

export class PersistenceMappingError extends Error {
  readonly code: PersistenceMappingErrorCode;
  /** snake_case DB table name, e.g. "content_plans" — for diagnostics only, never shown to end users. */
  readonly table: string;
  override readonly cause?: unknown;

  constructor(table: string, cause?: unknown) {
    super(`Invalid ${table} row: could not be mapped to a domain entity.`);
    this.name = 'PersistenceMappingError';
    this.code = 'INVALID_ROW';
    this.table = table;
    this.cause = cause;
  }
}

/** Runs `fromPersistence` logic and re-wraps any failure as a `PersistenceMappingError` for the given table — shared by every mapper's `from*Row()` function. */
export function mapRowOrThrow<Row, Entity>(
  table: string,
  row: Row,
  rehydrate: (row: Row) => Entity,
): Entity {
  try {
    return rehydrate(row);
  } catch (cause) {
    throw new PersistenceMappingError(table, cause);
  }
}
