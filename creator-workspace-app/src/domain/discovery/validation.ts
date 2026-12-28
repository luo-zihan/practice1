import { DomainValidationError } from '../errors';
import { validateNonEmptyTrimmed, validateTimestamp } from '../validation';

export function validateSourceRef(value: string): string {
  return validateNonEmptyTrimmed(value, 'EMPTY_TREND_SOURCE');
}

export function validateEvidence(value: string): string {
  return validateNonEmptyTrimmed(value, 'EMPTY_TREND_EVIDENCE');
}

/**
 * `observedAt` must be a valid ISO 8601 UTC timestamp and never after `now`. This is checked the
 * same way on both creation and rehydration — a legitimately-persisted `observedAt` is, by
 * definition, always at or before whatever "now" is at read time, so re-checking on rehydrate is
 * harmless and catches any corrupted future-dated data. See README "observedAt". Every failure
 * mode (bad format or in-the-future) throws the same `INVALID_OBSERVED_AT` code — callers never
 * need to distinguish "malformed" from "impossible" for this one field.
 */
export function validateObservedAt(value: string, now: string): string {
  const validated = validateTimestampOr(value, 'INVALID_OBSERVED_AT');
  if (Date.parse(validated) > Date.parse(now)) {
    throw new DomainValidationError('INVALID_OBSERVED_AT');
  }
  return validated;
}

/** `null` means no known expiration. If set, must be a valid timestamp strictly after `observedAt`. See README "expiresAt". */
export function validateExpiresAt(value: string | null, observedAt: string): string | null {
  if (value === null) return null;
  const validated = validateTimestampOr(value, 'INVALID_EXPIRES_AT');
  if (Date.parse(validated) <= Date.parse(observedAt)) {
    throw new DomainValidationError('INVALID_EXPIRES_AT');
  }
  return validated;
}

function validateTimestampOr(
  value: string,
  code: 'INVALID_OBSERVED_AT' | 'INVALID_EXPIRES_AT',
): string {
  try {
    return validateTimestamp(value);
  } catch {
    throw new DomainValidationError(code);
  }
}
