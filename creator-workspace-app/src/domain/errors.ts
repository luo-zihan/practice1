/**
 * Shared across every domain module (`creator/`, `discovery/`, `content/`, ...) — moved here from
 * `domain/creator/errors.ts` in P5.2 once a second module needed it, so no module has to import
 * "creator" just to get a generic validation error type. See `domain/README.md` "Domain
 * Validation Errors". P5.3 (`content/`) deliberately reuses `DELETED_ENTITY_MUTATION` and
 * `INVALID_STATUS_TRANSITION` from `creator/`/`discovery/` for the same concepts (a deleted
 * entity rejecting mutation; an archive/restore/pause/resume/cancel transition that isn't legal
 * from the current state) rather than adding `INVALID_CONTENT_STATUS_TRANSITION` — see
 * `domain/content/README.md`.
 */
export type DomainValidationErrorCode =
  // creator/
  | 'EMPTY_DISPLAY_NAME'
  | 'EMPTY_ACCOUNT_NAME'
  | 'INVALID_ID'
  | 'INVALID_TIMESTAMP'
  | 'INVALID_PLATFORM_KIND'
  | 'DELETED_ENTITY_MUTATION'
  | 'INVALID_STATUS_TRANSITION'
  | 'PLATFORM_ACCOUNT_ID_ALREADY_LINKED'
  // discovery/
  | 'EMPTY_IDEA_TITLE'
  | 'EMPTY_TOPIC_TITLE'
  | 'EMPTY_TREND_TITLE'
  | 'EMPTY_TREND_SOURCE'
  | 'EMPTY_TREND_EVIDENCE'
  | 'INVALID_OBSERVED_AT'
  | 'INVALID_EXPIRES_AT'
  | 'INVALID_TREND_SOURCE_TYPE'
  // content/
  | 'EMPTY_SERIES_NAME'
  | 'EMPTY_CONTENT_TITLE'
  | 'INVALID_CONTENT_TYPE'
  | 'INVALID_CONTENT_LIFECYCLE'
  | 'INVALID_CONTENT_RECORD_STATUS'
  | 'INVALID_PLANNED_PUBLISH_AT'
  | 'INVALID_SERIES_REFERENCE'
  | 'INVALID_TOPIC_REFERENCE';

/**
 * Domain-boundary validation error. `code` is the only thing callers should branch on — it is
 * deliberately not a display sentence (no Chinese/English UI copy). Future UI code maps `code` to
 * an i18n key; the domain layer must never know about presentation.
 */
export class DomainValidationError extends Error {
  readonly code: DomainValidationErrorCode;

  constructor(code: DomainValidationErrorCode) {
    super(code);
    this.name = 'DomainValidationError';
    this.code = code;
  }
}
