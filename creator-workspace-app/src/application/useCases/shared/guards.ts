import { ApplicationError } from '@/application/errors/ApplicationError';
import { mapPolicyDenialToApplicationError } from '@/application/errors/mapPolicyDenialToApplicationError';
import type { ContentSeries } from '@/domain/content/ContentSeries';
import type { ContentPlan } from '@/domain/content/ContentPlan';
import type { ContentPlanId, ContentSeriesId } from '@/domain/content/ids';
import type { CreatorAccount } from '@/domain/creator/CreatorAccount';
import type { CreatorProfile } from '@/domain/creator/CreatorProfile';
import type { CreatorAccountId, CreatorProfileId } from '@/domain/creator/ids';
import type { Idea } from '@/domain/discovery/Idea';
import type { Topic } from '@/domain/discovery/Topic';
import type { TrendTopic } from '@/domain/discovery/TrendTopic';
import type { IdeaId, TopicId, TrendTopicId } from '@/domain/discovery/ids';
import {
  canCreateCreatorAccount,
  evaluateAccountForCapability,
  type CreatorAccountCapability,
} from '@/domain/policies/creatorPolicies';
import {
  evaluateContentPlanSeriesAssignment,
  evaluateContentPlanTopicAssignment,
  type ContentPlanOwnership,
} from '@/domain/policies/contentPolicies';
import { evaluateDiscoveryAccountAssignment } from '@/domain/policies/discoveryPolicies';
import type { CreatorAccountRepository } from '@/domain/repositories/CreatorAccountRepository';
import type { CreatorProfileRepository } from '@/domain/repositories/CreatorProfileRepository';
import type { ContentPlanRepository } from '@/domain/repositories/ContentPlanRepository';
import type { ContentSeriesRepository } from '@/domain/repositories/ContentSeriesRepository';
import type { IdeaRepository } from '@/domain/repositories/IdeaRepository';
import type { TopicRepository } from '@/domain/repositories/TopicRepository';
import type { TrendTopicRepository } from '@/domain/repositories/TrendTopicRepository';
import { err, ok, type Result } from '@/lib/result';

/**
 * Reusable `ApplicationError` constructors for the two things that are NOT cross-entity policy
 * decisions — a repository lookup miss, and the "update returned false mid-transaction" state
 * drift case (§21 of the P5.7 spec). Every archived/deleted/ownership-mismatch rejection instead
 * comes from a `domain/policies/` decision mapped via `mapPolicyDenialToApplicationError()` — see
 * P5.8 spec §5/§15 and README "Ownership Validation".
 */
export function notFoundError(entity: string): ApplicationError {
  return new ApplicationError('NOT_FOUND', `${entity} not found.`);
}

export function entityDeletedError(entity: string): ApplicationError {
  return new ApplicationError('ENTITY_DELETED', `${entity} has been deleted.`);
}

/** Section 21 "Update Missing" — a `repository.update()` returning `false` after a successful read means the row disappeared mid-operation (state drift), mapped to CONFLICT rather than a fresh NOT_FOUND. */
export function updateMissingError(entity: string): ApplicationError {
  return new ApplicationError(
    'CONFLICT',
    `${entity} could not be updated — it may have changed or been removed.`,
  );
}

// ── CreatorProfile ──────────────────────────────────────────────────────────

/** NOT_FOUND if missing or soft-deleted — repository default visibility already excludes deleted rows, so "missing" and "deleted" are indistinguishable here by design (see P5.7 README §29). */
export function loadCreatorProfile(
  repo: CreatorProfileRepository,
  id: CreatorProfileId,
): Result<CreatorProfile, ApplicationError> {
  const profile = repo.getById(id);
  if (!profile) return err(notFoundError('CreatorProfile'));
  return ok(profile);
}

/** Adds the `canCreateCreatorAccount` (P5.8) operational-eligibility policy on top of `loadCreatorProfile` — used by every flow that requires an operational parent Profile (creating a new CreatorAccount/Idea/Topic/TrendTopic/ContentSeries/ContentPlan). */
export function loadOperationalCreatorProfile(
  repo: CreatorProfileRepository,
  id: CreatorProfileId,
): Result<CreatorProfile, ApplicationError> {
  const result = loadCreatorProfile(repo, id);
  if (!result.ok) return result;
  const decision = canCreateCreatorAccount(result.value);
  if (!decision.allowed) return err(mapPolicyDenialToApplicationError(decision.reason));
  return ok(result.value);
}

// ── CreatorAccount ───────────────────────────────────────────────────────────

/** NOT_FOUND if missing or soft-deleted (repository default visibility). No policy check — used by mutation use cases (rename/pause/archive/...) that operate directly on the account itself. */
export function loadCreatorAccount(
  repo: CreatorAccountRepository,
  id: CreatorAccountId,
): Result<CreatorAccount, ApplicationError> {
  const account = repo.getById(id);
  if (!account) return err(notFoundError('CreatorAccount'));
  return ok(account);
}

/**
 * Loads a CreatorAccount and runs it through `evaluateAccountForCapability()` (P5.8 —
 * `domain/policies/creatorPolicies.ts`) for the given capability: must belong to `expectedProfileId`
 * and be operationally eligible. PAUSED accounts are allowed for every capability except
 * `PUBLISH_CONTENT` — see the capability matrix in `creatorPolicies.ts`.
 */
export function loadAccountForCapability(
  repo: CreatorAccountRepository,
  accountId: CreatorAccountId,
  expectedProfileId: CreatorProfileId,
  capability: CreatorAccountCapability,
): Result<CreatorAccount, ApplicationError> {
  const account = repo.getById(accountId);
  if (!account) return err(notFoundError('CreatorAccount'));
  const decision = evaluateAccountForCapability(expectedProfileId, account, capability);
  if (!decision.allowed) return err(mapPolicyDenialToApplicationError(decision.reason));
  return ok(account);
}

/**
 * Loads a CreatorAccount for an Idea/Topic/TrendTopic create-with-account or assign-account flow,
 * via `evaluateDiscoveryAccountAssignment()` (P5.8 — `domain/policies/discoveryPolicies.ts`).
 * Defaults to the `ASSIGN_IDEA`-shaped rule; pass `capability` for a more specific one
 * (`COLLECT_IDEA`/`CREATE_TOPIC`).
 */
export function loadDiscoveryAccountAssignment(
  repo: CreatorAccountRepository,
  accountId: CreatorAccountId,
  expectedProfileId: CreatorProfileId,
  capability?: CreatorAccountCapability,
): Result<CreatorAccount, ApplicationError> {
  const account = repo.getById(accountId);
  if (!account) return err(notFoundError('CreatorAccount'));
  const decision = evaluateDiscoveryAccountAssignment({
    creatorProfileId: expectedProfileId,
    account,
    capability: capability ?? 'ASSIGN_IDEA',
  });
  if (!decision.allowed) return err(mapPolicyDenialToApplicationError(decision.reason));
  return ok(account);
}

// ── Idea / Topic / TrendTopic (direct mutation target) ────────────────────────

/** NOT_FOUND if missing or soft-deleted. No policy check — used by mutation use cases that operate directly on the Idea itself. */
export function loadIdea(repo: IdeaRepository, id: IdeaId): Result<Idea, ApplicationError> {
  const idea = repo.getById(id);
  if (!idea) return err(notFoundError('Idea'));
  return ok(idea);
}

/** NOT_FOUND if missing or soft-deleted. No policy check — used by mutation use cases that operate directly on the Topic itself. */
export function loadTopic(repo: TopicRepository, id: TopicId): Result<Topic, ApplicationError> {
  const topic = repo.getById(id);
  if (!topic) return err(notFoundError('Topic'));
  return ok(topic);
}

/** NOT_FOUND if missing or soft-deleted. No policy check — used by mutation use cases that operate directly on the TrendTopic itself. */
export function loadTrendTopic(
  repo: TrendTopicRepository,
  id: TrendTopicId,
): Result<TrendTopic, ApplicationError> {
  const trend = repo.getById(id);
  if (!trend) return err(notFoundError('TrendTopic'));
  return ok(trend);
}

// ── ContentPlan (direct mutation target) ──────────────────────────────────────

/** NOT_FOUND if missing or soft-deleted. No policy check — used by mutation use cases that operate directly on the ContentPlan itself. */
export function loadContentPlan(
  repo: ContentPlanRepository,
  id: ContentPlanId,
): Result<ContentPlan, ApplicationError> {
  const plan = repo.getById(id);
  if (!plan) return err(notFoundError('ContentPlan'));
  return ok(plan);
}

// ── ContentSeries ────────────────────────────────────────────────────────────

/** NOT_FOUND if missing or soft-deleted. No policy check — used by mutation use cases that operate directly on the Series itself. */
export function loadContentSeries(
  repo: ContentSeriesRepository,
  id: ContentSeriesId,
): Result<ContentSeries, ApplicationError> {
  const series = repo.getById(id);
  if (!series) return err(notFoundError('ContentSeries'));
  return ok(series);
}

/** Loads a Series for assignment to a ContentPlan, via `evaluateContentPlanSeriesAssignment()` (P5.8 — `domain/policies/contentPolicies.ts`): must belong to the same Profile AND Account, and not be archived. */
export function loadContentSeriesForAssignment(
  repo: ContentSeriesRepository,
  seriesId: ContentSeriesId,
  planOwnership: ContentPlanOwnership,
): Result<ContentSeries, ApplicationError> {
  const series = repo.getById(seriesId);
  if (!series) return err(notFoundError('ContentSeries'));
  const decision = evaluateContentPlanSeriesAssignment(planOwnership, series);
  if (!decision.allowed) return err(mapPolicyDenialToApplicationError(decision.reason));
  return ok(series);
}

// ── Topic reference (from ContentPlan) ────────────────────────────────────────

/** Loads a Topic for assignment to a ContentPlan, via `evaluateContentPlanTopicAssignment()` (P5.8 — `domain/policies/contentPolicies.ts`): must belong to the same Profile; its account must be `null` or the same Account. Deliberately no archived check — see that policy's doc comment. */
export function loadTopicForAssignment(
  repo: TopicRepository,
  topicId: TopicId,
  planOwnership: ContentPlanOwnership,
): Result<Topic, ApplicationError> {
  const topic = repo.getById(topicId);
  if (!topic) return err(notFoundError('Topic'));
  const decision = evaluateContentPlanTopicAssignment(planOwnership, topic);
  if (!decision.allowed) return err(mapPolicyDenialToApplicationError(decision.reason));
  return ok(topic);
}
