import { toTopicId, type TopicId } from '../discovery/ids';
import { DomainValidationError } from '../errors';
import { validateTimestamp } from '../validation';
import type { ContentRecordStatus } from './ContentPlan';
import { toContentSeriesId, type ContentSeriesId } from './ids';

/**
 * `plannedPublishAt` may be in the past (backfilling a historical plan is legitimate) — this
 * only checks the value is a well-formed ISO 8601 UTC timestamp when present. See
 * `README.md` "plannedPublishAt".
 */
export function validateOptionalPlannedPublishAt(value: string | null): string | null {
  if (value === null) return null;
  try {
    return validateTimestamp(value);
  } catch {
    throw new DomainValidationError('INVALID_PLANNED_PUBLISH_AT');
  }
}

/** Re-brands a persisted series-reference string, with a field-specific error code instead of the generic `INVALID_ID`. */
export function toContentSeriesReference(value: string): ContentSeriesId {
  try {
    return toContentSeriesId(value);
  } catch {
    throw new DomainValidationError('INVALID_SERIES_REFERENCE');
  }
}

/** Re-brands a persisted topic-reference string, with a field-specific error code instead of the generic `INVALID_ID`. */
export function toTopicReference(value: string): TopicId {
  try {
    return toTopicId(value);
  } catch {
    throw new DomainValidationError('INVALID_TOPIC_REFERENCE');
  }
}

/**
 * `recordStatus`/`archivedAt` structural consistency — only checked on rehydrate (factories and
 * mutations already construct these two fields together correctly by construction, so this would
 * never fire for entities built through this module). `ARCHIVED` requires a non-null
 * `archivedAt`; every other `recordStatus` requires a null one. `deletedAt` is independent and
 * may coexist with any `recordStatus`, including `ARCHIVED` (soft-deleting an archived plan is
 * legal — see README "Delete / Archive / Pause / Cancel").
 */
export function assertRecordStatusArchivedAtConsistency(
  recordStatus: ContentRecordStatus,
  archivedAt: string | null,
): void {
  const isArchived = recordStatus === 'ARCHIVED';
  if (isArchived !== (archivedAt !== null)) {
    throw new DomainValidationError('INVALID_CONTENT_RECORD_STATUS');
  }
}
