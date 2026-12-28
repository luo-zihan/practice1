import { ApplicationError } from '@/application/errors/ApplicationError';
import { mapPolicyDenialToApplicationError } from '@/application/errors/mapPolicyDenialToApplicationError';
import type { UnitOfWork } from '@/application/transaction/UnitOfWork';
import type { ContentSeries } from '@/domain/content/ContentSeries';
import { createContentSeries } from '@/domain/content/factories';
import type { CreatorAccountId, CreatorProfileId } from '@/domain/creator/ids';
import { evaluateContentSeriesAccountEligibility } from '@/domain/policies/contentPolicies';
import { err, ok, type Result } from '@/lib/result';
import type { CreateUseCaseDependencies } from '../shared/dependencies';
import { loadCreatorAccount, loadCreatorProfile } from '../shared/guards';
import { runTransactional } from '../shared/runTransactional';

export interface CreateContentSeriesInput {
  readonly creatorProfileId: CreatorProfileId;
  readonly creatorAccountId: CreatorAccountId;
  readonly name: string;
  readonly description?: string | null;
}

export interface CreateContentSeriesUseCase {
  execute(input: CreateContentSeriesInput): Promise<Result<ContentSeries, ApplicationError>>;
}

/**
 * `creatorAccountId` is required (unlike Idea/Topic) — a Series always belongs to exactly one
 * account/brand context, see domain/content/README.md §3. Eligibility (Profile operational,
 * Account owned-by-and-eligible-for `CREATE_SERIES`) is one policy decision — see P5.8
 * `domain/policies/contentPolicies.ts` `evaluateContentSeriesAccountEligibility()`.
 */
export function createCreateContentSeriesUseCase(
  unitOfWork: UnitOfWork,
  deps: CreateUseCaseDependencies = {},
): CreateContentSeriesUseCase {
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

        const eligibility = evaluateContentSeriesAccountEligibility({
          creatorProfileId: input.creatorProfileId,
          profile: profile.value,
          account: account.value,
        });
        if (!eligibility.allowed) {
          return err(mapPolicyDenialToApplicationError(eligibility.reason));
        }

        const series = createContentSeries(
          {
            creatorProfileId: input.creatorProfileId,
            creatorAccountId: input.creatorAccountId,
            name: input.name,
            description: input.description ?? null,
          },
          deps,
        );
        ctx.repositories.contentSeries.insert(series);
        return ok(series);
      });
    },
  };
}
