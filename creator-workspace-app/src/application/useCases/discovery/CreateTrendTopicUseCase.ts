import { ApplicationError } from '@/application/errors/ApplicationError';
import type { UnitOfWork } from '@/application/transaction/UnitOfWork';
import type { CreatorAccountId, CreatorProfileId } from '@/domain/creator/ids';
import { createTrendTopic } from '@/domain/discovery/factories';
import type { TrendSourceType } from '@/domain/discovery/TrendSourceType';
import type { TrendTopic } from '@/domain/discovery/TrendTopic';
import { ok, type Result } from '@/lib/result';
import type { CreateUseCaseDependencies } from '../shared/dependencies';
import { loadDiscoveryAccountAssignment, loadOperationalCreatorProfile } from '../shared/guards';
import { runTransactional } from '../shared/runTransactional';

export interface CreateTrendTopicInput {
  readonly creatorProfileId: CreatorProfileId;
  readonly creatorAccountId?: CreatorAccountId | null;
  readonly title: string;
  readonly sourceType: TrendSourceType;
  readonly sourceRef: string;
  readonly evidence: string;
  readonly observedAt: string;
  readonly expiresAt?: string | null;
}

export interface CreateTrendTopicUseCase {
  execute(input: CreateTrendTopicInput): Promise<Result<TrendTopic, ApplicationError>>;
}

/**
 * Same profile/account ownership rule as CreateIdeaUseCase/CreateTopicUseCase.
 * `observedAt`/`expiresAt`/`evidence` shape validation is entirely the domain factory's
 * responsibility — no AI/trend-detection flow is built here, see ../../README.md "No AI Flow".
 */
export function createCreateTrendTopicUseCase(
  unitOfWork: UnitOfWork,
  deps: CreateUseCaseDependencies = {},
): CreateTrendTopicUseCase {
  return {
    async execute(input) {
      return runTransactional(unitOfWork, (ctx) => {
        const profile = loadOperationalCreatorProfile(
          ctx.repositories.creatorProfiles,
          input.creatorProfileId,
        );
        if (!profile.ok) return profile;

        const accountId = input.creatorAccountId ?? null;
        if (accountId !== null) {
          const account = loadDiscoveryAccountAssignment(
            ctx.repositories.creatorAccounts,
            accountId,
            input.creatorProfileId,
            'COLLECT_IDEA',
          );
          if (!account.ok) return account;
        }

        const trend = createTrendTopic(
          {
            creatorProfileId: input.creatorProfileId,
            creatorAccountId: accountId,
            title: input.title,
            sourceType: input.sourceType,
            sourceRef: input.sourceRef,
            evidence: input.evidence,
            observedAt: input.observedAt,
            expiresAt: input.expiresAt ?? null,
          },
          deps,
        );
        ctx.repositories.trendTopics.insert(trend);
        return ok(trend);
      });
    },
  };
}
