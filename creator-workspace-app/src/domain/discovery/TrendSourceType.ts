import { DomainValidationError } from '../errors';

/**
 * Deliberately coarse this milestone — not `TIKTOK_TRENDING`/`XIAOHONGSHU_HOT`/`GOOGLE_TRENDS`.
 * Which specific provider/platform observed the trend belongs in `sourceRef` (or future provider
 * metadata), not in the type enum — see `README.md` "Trend Source Type". Expand only once a real
 * trend integration exists that needs to branch on it.
 */
export const TREND_SOURCE_TYPES = [
  'PLATFORM',
  'ARTICLE',
  'SEARCH',
  'MANUAL_OBSERVATION',
  'OTHER',
] as const;

export type TrendSourceType = (typeof TREND_SOURCE_TYPES)[number];

export function isTrendSourceType(value: string): value is TrendSourceType {
  return (TREND_SOURCE_TYPES as readonly string[]).includes(value);
}

/** Validates an untrusted string (e.g. from rehydration) into a `TrendSourceType`. */
export function toTrendSourceType(value: string): TrendSourceType {
  if (!isTrendSourceType(value)) {
    throw new DomainValidationError('INVALID_TREND_SOURCE_TYPE');
  }
  return value;
}
