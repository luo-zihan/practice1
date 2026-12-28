/**
 * Shared, feature-neutral pieces reused across the P5.6 list-query contracts
 * (`IdeaListQuery`, `ContentPlanListQuery`, ...). Deliberately NOT a generic
 * `GenericRepositoryQuery<T>` that every repository is forced into — each repository defines its
 * own query interface and sort enum (see `../README.md` "Query Objects"); this file only holds
 * the handful of primitives that are genuinely identical everywhere: pagination shape/limits and
 * the validation error type.
 */

export const DEFAULT_LIST_LIMIT = 50;
export const MAX_LIST_LIMIT = 100;

export interface PaginationInput {
  /** Defaults to `DEFAULT_LIST_LIMIT` (50) when omitted. Must be > 0 and <= `MAX_LIST_LIMIT` (100). */
  readonly limit?: number;
  /** Defaults to 0. Must be >= 0. Offset-based this milestone — see `../README.md` "Pagination Strategy" for the documented cursor upgrade path. */
  readonly offset?: number;
}

export interface NormalizedPagination {
  readonly limit: number;
  readonly offset: number;
}

/**
 * Query-shape rejection — deliberately NOT `DomainValidationError` (see `../README.md`
 * "RepositoryQueryValidationError, not DomainValidationError"): a malformed `limit`/date-range is
 * a persistence/query-contract concern, not a domain entity field failing its own invariant.
 */
export type RepositoryQueryValidationErrorCode =
  'INVALID_LIMIT' | 'INVALID_OFFSET' | 'INVALID_DATE_RANGE';

export class RepositoryQueryValidationError extends Error {
  readonly code: RepositoryQueryValidationErrorCode;

  constructor(code: RepositoryQueryValidationErrorCode, message: string) {
    super(message);
    this.name = 'RepositoryQueryValidationError';
    this.code = code;
  }
}

/** Shared by every repository's list query validator. Never silently clamps an out-of-range value — rejects instead, so a caller passing `limit: 100000` finds out immediately rather than getting a silently truncated page. */
export function validatePagination(input: PaginationInput = {}): NormalizedPagination {
  const limit = input.limit ?? DEFAULT_LIST_LIMIT;
  const offset = input.offset ?? 0;

  if (!Number.isInteger(limit) || limit <= 0) {
    throw new RepositoryQueryValidationError('INVALID_LIMIT', 'limit must be a positive integer.');
  }
  if (limit > MAX_LIST_LIMIT) {
    throw new RepositoryQueryValidationError(
      'INVALID_LIMIT',
      `limit must not exceed ${MAX_LIST_LIMIT}.`,
    );
  }
  if (!Number.isInteger(offset) || offset < 0) {
    throw new RepositoryQueryValidationError(
      'INVALID_OFFSET',
      'offset must be a non-negative integer.',
    );
  }

  return { limit, offset };
}

/** Shared by every list query with an optional `[from, to]` timestamp range (e.g. `ContentPlanListQuery.plannedPublishFrom/To`). */
export function validateOptionalDateRange(from: string | undefined, to: string | undefined): void {
  if (from === undefined || to === undefined) return;
  if (Date.parse(from) > Date.parse(to)) {
    throw new RepositoryQueryValidationError(
      'INVALID_DATE_RANGE',
      'Range start must not be after range end.',
    );
  }
}
