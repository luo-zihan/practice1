import { DomainValidationError } from '../errors';

/**
 * Deliberately one literal per platform, not a coarse grouping like `SHORT_VIDEO_PLATFORM` —
 * TikTok and Douyin (and any future platform sharing a "shape") have different publishing
 * semantics and will diverge further once `PlatformVersion`/metrics exist. See
 * `src/domain/creator/README.md` "Platform Kind".
 */
export const PLATFORM_KINDS = [
  'XIAOHONGSHU',
  'TIKTOK',
  'DOUYIN',
  'INSTAGRAM',
  'YOUTUBE',
  'THREADS',
  'CUSTOM',
] as const;

export type PlatformKind = (typeof PLATFORM_KINDS)[number];

export function isPlatformKind(value: string): value is PlatformKind {
  return (PLATFORM_KINDS as readonly string[]).includes(value);
}

/** Validates an untrusted string (e.g. from rehydration) into a `PlatformKind`. */
export function toPlatformKind(value: string): PlatformKind {
  if (!isPlatformKind(value)) {
    throw new DomainValidationError('INVALID_PLATFORM_KIND');
  }
  return value;
}
