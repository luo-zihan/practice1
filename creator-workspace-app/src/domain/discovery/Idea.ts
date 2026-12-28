import type { CreatorAccountId, CreatorProfileId } from '../creator/ids';
import type { IdeaId } from './ids';

export type IdeaStatus = 'ACTIVE' | 'ARCHIVED';

/**
 * A raw, possibly incomplete, not-yet-organized thought — the loosest unit in the discovery
 * domain. Not "used" tracking here: whether an Idea has already fed into a Topic is a downstream
 * reference concern, not an Idea `status` value — see `README.md` "Idea vs. Topic".
 */
export interface Idea {
  readonly id: IdeaId;
  readonly creatorProfileId: CreatorProfileId;
  /** `null` — an Idea can live in a cross-account inbox before anyone decides which account it belongs to. See README "Account Optionality". */
  readonly creatorAccountId: CreatorAccountId | null;
  readonly title: string;
  readonly notes: string | null;
  readonly status: IdeaStatus;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly archivedAt: string | null;
  readonly deletedAt: string | null;
}
