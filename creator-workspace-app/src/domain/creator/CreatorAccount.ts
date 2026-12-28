import type { CreatorAccountId, CreatorProfileId } from './ids';
import type { PlatformKind } from './PlatformKind';

/**
 * No separate `DELETED` status — same reasoning as `CreatorProfileStatus`, see
 * `CreatorProfile.ts`. `PAUSED` means content operations are paused but the account still exists;
 * `ARCHIVED` means it's no longer in daily use but its history is retained. See README
 * "Archive vs. Pause vs. Delete".
 */
export type CreatorAccountStatus = 'ACTIVE' | 'PAUSED' | 'ARCHIVED';

/**
 * Represents one real content-operating account / brand context (a Xiaohongshu account, a TikTok
 * account, a custom non-platform creator context, ...). Always belongs to exactly one
 * `CreatorProfile` — see README "Aggregate Decision" for why this is its own aggregate root
 * rather than nested inside `CreatorProfile`.
 */
export interface CreatorAccount {
  readonly id: CreatorAccountId;
  readonly creatorProfileId: CreatorProfileId;
  readonly name: string;
  /** Immutable after creation this milestone — see README "Platform Kind Immutability". */
  readonly platformKind: PlatformKind;
  /** The platform's own stable external account identifier. `null` until linked (or for `CUSTOM` accounts, which may never have one). */
  readonly platformAccountId: string | null;
  readonly handle: string | null;
  readonly status: CreatorAccountStatus;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly archivedAt: string | null;
  readonly deletedAt: string | null;
}
