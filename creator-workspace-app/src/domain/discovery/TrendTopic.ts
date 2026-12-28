import type { CreatorAccountId, CreatorProfileId } from '../creator/ids';
import type { TrendSourceType } from './TrendSourceType';
import type { TrendTopicId } from './ids';

export type TrendTopicStatus = 'ACTIVE' | 'ARCHIVED';

/**
 * Records that, at some point, some source supported treating a topic as a trend — never a
 * guarantee that it's currently popular, will drive traffic, or is worth making content about.
 * See `README.md` "TrendTopic Is Not Trend Truth". `observedAt`/`expiresAt` help UI judge
 * freshness; they are not a persisted "is this hot right now" claim.
 */
export interface TrendTopic {
  readonly id: TrendTopicId;
  readonly creatorProfileId: CreatorProfileId;
  readonly creatorAccountId: CreatorAccountId | null;
  readonly title: string;
  readonly sourceType: TrendSourceType;
  /** Required regardless of `sourceType` — even `MANUAL_OBSERVATION` needs an understandable reference (e.g. "creator manual observation"), never just the bare source type. See README "sourceRef". */
  readonly sourceRef: string;
  /** Why this was treated as a trend — a bare AI "this might be popular" guess is not sufficient evidence on its own. See README "Evidence". Domain only checks presence, never truthfulness. */
  readonly evidence: string;
  /** When the trend was observed — distinct from `createdAt` (when the row was created in this app). Immutable after creation; see README "observedAt vs. createdAt". */
  readonly observedAt: string;
  /** `null` = no known expiration. If set, always strictly after `observedAt`. Expiration is never physically enforced here — see `isTrendTopicExpired()`. */
  readonly expiresAt: string | null;
  readonly status: TrendTopicStatus;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly archivedAt: string | null;
  readonly deletedAt: string | null;
}

/**
 * Derived, not persisted — there is deliberately no `status: 'EXPIRED'` value, which would create
 * a second, driftable source of truth alongside `expiresAt`. See README "Expiration".
 */
export function isTrendTopicExpired(trend: TrendTopic, now: string): boolean {
  if (trend.expiresAt === null) return false;
  return Date.parse(trend.expiresAt) <= Date.parse(now);
}
