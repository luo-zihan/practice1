import { DomainValidationError } from '../errors';

/**
 * Content **format**, deliberately separate from platform (`PlatformKind`, `domain/creator/`) —
 * a `SHORT_VIDEO` can go to TikTok, Reels, Douyin, or Xiaohongshu; the platform is a property of
 * a future `PlatformVersion`, never encoded into `ContentType` itself. See
 * `domain/content/README.md` "ContentType".
 */
export const CONTENT_TYPES = [
  'SHORT_VIDEO',
  'IMAGE_TEXT',
  'LONG_VIDEO',
  'SHORT_TEXT',
  'LIVE',
  'OTHER',
] as const;

export type ContentType = (typeof CONTENT_TYPES)[number];

export function isContentType(value: string): value is ContentType {
  return (CONTENT_TYPES as readonly string[]).includes(value);
}

/** Validates an untrusted string (e.g. from rehydration) into a `ContentType`. */
export function toContentType(value: string): ContentType {
  if (!isContentType(value)) {
    throw new DomainValidationError('INVALID_CONTENT_TYPE');
  }
  return value;
}
