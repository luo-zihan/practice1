import { isValidIsoTimestamp } from '@/lib/clock';
import { DomainValidationError, type DomainValidationErrorCode } from './errors';

/**
 * Generic trim-and-reject-empty validator, shared across every domain module (moved here from
 * `domain/creator/validation.ts` in P5.2 for the same reason as `errors.ts` — see
 * `domain/README.md`). The caller supplies which error code to throw, since the same shape of
 * validation applies to differently-named fields (`displayName`, `title`, ...).
 */
export function validateNonEmptyTrimmed(value: string, code: DomainValidationErrorCode): string {
  const trimmed = value.trim();
  if (trimmed.length === 0) {
    throw new DomainValidationError(code);
  }
  return trimmed;
}

export function validateTimestamp(value: string): string {
  if (!isValidIsoTimestamp(value)) {
    throw new DomainValidationError('INVALID_TIMESTAMP');
  }
  return value;
}

/** `null` is always a valid "not set" value for optional fields — only non-null strings go through trim validation. */
export function validateOptionalTrimmed(value: string | null): string | null {
  if (value === null) return null;
  const trimmed = value.trim();
  return trimmed.length === 0 ? null : trimmed;
}
