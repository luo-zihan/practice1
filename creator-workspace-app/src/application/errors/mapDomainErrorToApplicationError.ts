import { DomainValidationError, type DomainValidationErrorCode } from '@/domain/errors';
import { ApplicationError, type ApplicationErrorCode } from './ApplicationError';

/**
 * P5.7 — the one deliberate, narrow exception (alongside mapDatabaseErrorToApplicationError.ts)
 * to "application depends on infrastructure only through an injected interface": this file
 * imports `DomainValidationError` from `@/domain`, which is allowed — `domain/` is the layer
 * application is explicitly permitted to depend on (see ../README.md "Layer Role"). Centralizing
 * this switch here means individual use cases never repeat a
 * `try/catch + switch (error.code)` themselves — see ../README.md "Domain Error Mapping".
 */
const CODE_MAP: Record<DomainValidationErrorCode, ApplicationErrorCode> = {
  // Generic field validation across every domain module.
  EMPTY_DISPLAY_NAME: 'VALIDATION_ERROR',
  EMPTY_ACCOUNT_NAME: 'VALIDATION_ERROR',
  INVALID_ID: 'VALIDATION_ERROR',
  INVALID_TIMESTAMP: 'VALIDATION_ERROR',
  INVALID_PLATFORM_KIND: 'VALIDATION_ERROR',
  EMPTY_IDEA_TITLE: 'VALIDATION_ERROR',
  EMPTY_TOPIC_TITLE: 'VALIDATION_ERROR',
  EMPTY_TREND_TITLE: 'VALIDATION_ERROR',
  EMPTY_TREND_SOURCE: 'VALIDATION_ERROR',
  EMPTY_TREND_EVIDENCE: 'VALIDATION_ERROR',
  INVALID_OBSERVED_AT: 'VALIDATION_ERROR',
  INVALID_EXPIRES_AT: 'VALIDATION_ERROR',
  INVALID_TREND_SOURCE_TYPE: 'VALIDATION_ERROR',
  EMPTY_SERIES_NAME: 'VALIDATION_ERROR',
  EMPTY_CONTENT_TITLE: 'VALIDATION_ERROR',
  INVALID_CONTENT_TYPE: 'VALIDATION_ERROR',
  INVALID_CONTENT_LIFECYCLE: 'VALIDATION_ERROR',
  INVALID_CONTENT_RECORD_STATUS: 'VALIDATION_ERROR',
  INVALID_PLANNED_PUBLISH_AT: 'VALIDATION_ERROR',
  INVALID_SERIES_REFERENCE: 'VALIDATION_ERROR',
  INVALID_TOPIC_REFERENCE: 'VALIDATION_ERROR',
  // Lifecycle/state guards.
  DELETED_ENTITY_MUTATION: 'ENTITY_DELETED',
  INVALID_STATUS_TRANSITION: 'INVALID_STATE_TRANSITION',
  // Already-linked platform id is a conflict with existing state, not a malformed field.
  PLATFORM_ACCOUNT_ID_ALREADY_LINKED: 'CONFLICT',
};

/**
 * Translates a `DomainValidationError` into an `ApplicationError` a use case can put in a
 * `Result`. `error.code` (never `error.message`, which is just the code re-stated — see
 * `domain/errors.ts`) drives the mapping; the original error is kept as `cause` for development
 * debugging only, same convention as `mapDatabaseErrorToApplicationError.ts`.
 */
export function mapDomainErrorToApplicationError(error: DomainValidationError): ApplicationError {
  return new ApplicationError(CODE_MAP[error.code], error.code, error);
}

export function isDomainValidationError(value: unknown): value is DomainValidationError {
  return value instanceof DomainValidationError;
}
