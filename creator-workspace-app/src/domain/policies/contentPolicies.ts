import type { ContentSeries } from '../content/ContentSeries';
import type { CreatorAccount } from '../creator/CreatorAccount';
import type { CreatorProfile } from '../creator/CreatorProfile';
import type { CreatorAccountId, CreatorProfileId } from '../creator/ids';
import type { Topic } from '../discovery/Topic';
import {
  evaluateAccountForCapability,
  evaluateCreatorProfileOperational,
  type AccountForCapabilityDenialReason,
  type CreatorProfileOperationalDenialReason,
} from './creatorPolicies';
import { allowed, denied, type PolicyDecision } from './types';

export interface AccountEligibilityInput {
  readonly creatorProfileId: CreatorProfileId;
  readonly profile: CreatorProfile;
  readonly account: CreatorAccount;
}

export type AccountEligibilityDenialReason =
  CreatorProfileOperationalDenialReason | AccountForCapabilityDenialReason;

/** Profile must be operational AND Account must be owned-by-and-eligible-for `CREATE_SERIES`. Centralizes what `CreateContentSeriesUseCase` previously checked as two separate, hand-written steps (P5.8 spec §7). */
export function evaluateContentSeriesAccountEligibility(
  input: AccountEligibilityInput,
): PolicyDecision<AccountEligibilityDenialReason> {
  const profileDecision = evaluateCreatorProfileOperational(input.profile);
  if (!profileDecision.allowed) return profileDecision;
  return evaluateAccountForCapability(input.creatorProfileId, input.account, 'CREATE_SERIES');
}

/** Same shape as `evaluateContentSeriesAccountEligibility()`, for `CREATE_CONTENT_PLAN` (P5.8 spec §8). */
export function evaluateContentPlanAccountEligibility(
  input: AccountEligibilityInput,
): PolicyDecision<AccountEligibilityDenialReason> {
  const profileDecision = evaluateCreatorProfileOperational(input.profile);
  if (!profileDecision.allowed) return profileDecision;
  return evaluateAccountForCapability(input.creatorProfileId, input.account, 'CREATE_CONTENT_PLAN');
}

/** The Profile/Account a ContentPlan already belongs to (or will belong to) — the anchor every Series/Topic reference is checked against. */
export interface ContentPlanOwnership {
  readonly creatorProfileId: CreatorProfileId;
  readonly creatorAccountId: CreatorAccountId;
}

export type ContentSeriesAssignmentDenialReason =
  'SERIES_PROFILE_MISMATCH' | 'SERIES_ACCOUNT_MISMATCH' | 'SERIES_ARCHIVED' | 'SERIES_DELETED';

/**
 * Governs assigning a Series to a ContentPlan — at creation (`CreateContentPlanUseCase`) or via
 * `AssignContentPlanSeriesUseCase`. This is a **new-assignment** eligibility check, not a
 * "is this plan's existing reference still valid" check — a ContentPlan already pointing at a
 * Series that later gets archived/deleted keeps that historical reference; only a *new* attempt
 * to assign is gated here. See README "New Assignment vs. Historical Reference".
 */
export function evaluateContentPlanSeriesAssignment(
  planOwnership: ContentPlanOwnership,
  series: ContentSeries,
): PolicyDecision<ContentSeriesAssignmentDenialReason> {
  if (series.deletedAt !== null) return denied('SERIES_DELETED');
  if (series.creatorProfileId !== planOwnership.creatorProfileId) {
    return denied('SERIES_PROFILE_MISMATCH');
  }
  if (series.creatorAccountId !== planOwnership.creatorAccountId) {
    return denied('SERIES_ACCOUNT_MISMATCH');
  }
  if (series.status === 'ARCHIVED') return denied('SERIES_ARCHIVED');
  return allowed;
}

export type ContentPlanTopicAssignmentDenialReason =
  'TOPIC_PROFILE_MISMATCH' | 'TOPIC_ACCOUNT_MISMATCH' | 'TOPIC_DELETED';

/**
 * Governs assigning a Topic to a ContentPlan — same new-assignment-only scope as
 * `evaluateContentPlanSeriesAssignment()`. `topic.creatorAccountId === null` (cross-account Topic)
 * is always allowed; a Topic already assigned to a *different* account is rejected. Deliberately
 * **no archived check** — P5.7 spec §11/§12 already decided a Topic reference is not
 * archive-gated the way a Series reference is (see `domain/content/README.md`); this P5.8
 * refactor preserves that decision rather than silently tightening it.
 */
export function evaluateContentPlanTopicAssignment(
  planOwnership: ContentPlanOwnership,
  topic: Topic,
): PolicyDecision<ContentPlanTopicAssignmentDenialReason> {
  if (topic.deletedAt !== null) return denied('TOPIC_DELETED');
  if (topic.creatorProfileId !== planOwnership.creatorProfileId) {
    return denied('TOPIC_PROFILE_MISMATCH');
  }
  if (
    topic.creatorAccountId !== null &&
    topic.creatorAccountId !== planOwnership.creatorAccountId
  ) {
    return denied('TOPIC_ACCOUNT_MISMATCH');
  }
  return allowed;
}
