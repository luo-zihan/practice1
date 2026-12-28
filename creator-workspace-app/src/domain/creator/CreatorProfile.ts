import type { CreatorProfileId } from './ids';

/**
 * No separate `DELETED` status — soft-delete is tracked independently via `deletedAt`, never
 * duplicated into `status`, so there is exactly one source of truth for "is this deleted". See
 * README "Lifecycle".
 */
export type CreatorProfileStatus = 'ACTIVE' | 'ARCHIVED';

/**
 * Represents the app user's overall creator identity — the upper-level identity that can own
 * multiple `CreatorAccount`s. Not a database row: no `snake_case`, no SQL-shaped fields. See
 * README "CreatorProfile".
 */
export interface CreatorProfile {
  readonly id: CreatorProfileId;
  readonly displayName: string;
  readonly status: CreatorProfileStatus;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly archivedAt: string | null;
  readonly deletedAt: string | null;
}
