/**
 * Injectable time source. Domain factories/mutations accept a `Clock` (defaulting to
 * `systemClock`) instead of calling `new Date().toISOString()` directly, so tests can supply a
 * fixed/sequential clock and never depend on real system time — see `src/domain/creator/README.md`.
 */
export interface Clock {
  /** Current instant as an ISO 8601 UTC string (`Date.prototype.toISOString()` shape). */
  now(): string;
}

export const systemClock: Clock = {
  now: () => new Date().toISOString(),
};

const ISO_8601_UTC_PATTERN = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z$/;

/** True only for the exact `toISOString()` shape — not just "anything `Date.parse` accepts". */
export function isValidIsoTimestamp(value: string): boolean {
  return ISO_8601_UTC_PATTERN.test(value) && !Number.isNaN(Date.parse(value));
}
