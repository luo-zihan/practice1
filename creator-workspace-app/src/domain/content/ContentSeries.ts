import type { CreatorAccountId, CreatorProfileId } from '../creator/ids';
import type { ContentSeriesId } from './ids';

export type ContentSeriesStatus = 'ACTIVE' | 'ARCHIVED';

/**
 * A set of content sharing a common theme, continuity, or brand structure (a "180-day weight
 * loss plan", an "INTP growth log" series, ...). Never holds its `ContentPlan`s inline — see
 * `README.md` "Aggregate" for why archiving/deleting a series never cascades to its plans.
 */
export interface ContentSeries {
  readonly id: ContentSeriesId;
  readonly creatorProfileId: CreatorProfileId;
  /** Required and immutable — a series always belongs to exactly one creator account/brand context. See README "CreatorAccount Ownership". */
  readonly creatorAccountId: CreatorAccountId;
  readonly name: string;
  readonly description: string | null;
  readonly status: ContentSeriesStatus;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly archivedAt: string | null;
  readonly deletedAt: string | null;
}
