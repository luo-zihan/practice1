import type { CreatorAccountId, CreatorProfileId } from '../creator/ids';
import type { TopicId } from './ids';

export type TopicStatus = 'ACTIVE' | 'ARCHIVED';

/**
 * An organized, executable content direction — distinct from `ContentPlan` (not built this
 * milestone), which is the actual scheduling/production unit. A Topic may be reused by multiple
 * future `ContentPlan`s and may or may not have originated from an `Idea` — see `README.md`
 * "Idea vs. Topic".
 */
export interface Topic {
  readonly id: TopicId;
  readonly creatorProfileId: CreatorProfileId;
  /** `null` allowed at the domain level; a future ContentPlan-creation use case must require a resolved account before scheduling — see README "Account Optionality". */
  readonly creatorAccountId: CreatorAccountId | null;
  readonly title: string;
  readonly summary: string | null;
  readonly status: TopicStatus;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly archivedAt: string | null;
  readonly deletedAt: string | null;
}
