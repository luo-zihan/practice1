import { ApplicationError } from '@/application/errors/ApplicationError';
import { mapPolicyDenialToApplicationError } from '@/application/errors/mapPolicyDenialToApplicationError';
import type { UnitOfWork } from '@/application/transaction/UnitOfWork';
import type { ContentPlan } from '@/domain/content/ContentPlan';
import type { ContentType } from '@/domain/content/ContentType';
import { createContentPlan } from '@/domain/content/factories';
import type { ContentSeriesId } from '@/domain/content/ids';
import type { CreatorAccountId, CreatorProfileId } from '@/domain/creator/ids';
import type { TopicId } from '@/domain/discovery/ids';
import { evaluateContentPlanAccountEligibility } from '@/domain/policies/contentPolicies';
import { err, ok, type Result } from '@/lib/result';
import type { CreateUseCaseDependencies } from '../shared/dependencies';
import {
  loadContentSeriesForAssignment,
  loadCreatorAccount,
  loadCreatorProfile,
  loadTopicForAssignment,
} from '../shared/guards';
import { runTransactional } from '../shared/runTransactional';

export interface CreateContentPlanInput {
  readonly creatorProfileId: CreatorProfileId;
  readonly creatorAccountId: CreatorAccountId;
  readonly seriesId?: ContentSeriesId | null;
  readonly topicId?: TopicId | null;
  readonly title: string;
  readonly contentType: ContentType;
  readonly plannedPublishAt?: string | null;
}

export interface CreateContentPlanUseCase {
  execute(input: CreateContentPlanInput): Promise<Result<ContentPlan, ApplicationError>>;
}

/**
 * The busiest Create use case this milestone — validates the full ownership graph inside one
 * transaction before ever calling the domain factory, so no check can be bypassed by relying on
 * a database FK alone (there is no FK at all — see ../../README.md "Ownership Validation").
 * Every cross-entity check is now a `domain/policies/` decision (P5.8) rather than hand-rolled
 * comparisons:
 *
 * 1. Profile + Account eligibility — `evaluateContentPlanAccountEligibility()`.
 * 2. If `seriesId`: `evaluateContentPlanSeriesAssignment()` (via `loadContentSeriesForAssignment`).
 * 3. If `topicId`: `evaluateContentPlanTopicAssignment()` (via `loadTopicForAssignment`).
 */
export function createCreateContentPlanUseCase(
  unitOfWork: UnitOfWork,
  deps: CreateUseCaseDependencies = {},
): CreateContentPlanUseCase {
  return {
    async execute(input) {
      return runTransactional(unitOfWork, (ctx) => {
        const profile = loadCreatorProfile(
          ctx.repositories.creatorProfiles,
          input.creatorProfileId,
        );
        if (!profile.ok) return profile;

        const account = loadCreatorAccount(
          ctx.repositories.creatorAccounts,
          input.creatorAccountId,
        );
        if (!account.ok) return account;

        const eligibility = evaluateContentPlanAccountEligibility({
          creatorProfileId: input.creatorProfileId,
          profile: profile.value,
          account: account.value,
        });
        if (!eligibility.allowed) {
          return err(mapPolicyDenialToApplicationError(eligibility.reason));
        }

        const planOwnership = {
          creatorProfileId: input.creatorProfileId,
          creatorAccountId: input.creatorAccountId,
        };

        const seriesId = input.seriesId ?? null;
        if (seriesId !== null) {
          const series = loadContentSeriesForAssignment(
            ctx.repositories.contentSeries,
            seriesId,
            planOwnership,
          );
          if (!series.ok) return series;
        }

        const topicId = input.topicId ?? null;
        if (topicId !== null) {
          const topic = loadTopicForAssignment(ctx.repositories.topics, topicId, planOwnership);
          if (!topic.ok) return topic;
        }

        const plan = createContentPlan(
          {
            creatorProfileId: input.creatorProfileId,
            creatorAccountId: input.creatorAccountId,
            seriesId,
            topicId,
            title: input.title,
            contentType: input.contentType,
            plannedPublishAt: input.plannedPublishAt ?? null,
          },
          deps,
        );
        ctx.repositories.contentPlans.insert(plan);
        return ok(plan);
      });
    },
  };
}
