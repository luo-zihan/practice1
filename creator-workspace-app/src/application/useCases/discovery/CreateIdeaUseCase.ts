import { ApplicationError } from '@/application/errors/ApplicationError';
import type { UnitOfWork } from '@/application/transaction/UnitOfWork';
import type { CreatorAccountId, CreatorProfileId } from '@/domain/creator/ids';
import type { Idea } from '@/domain/discovery/Idea';
import { createIdea } from '@/domain/discovery/factories';
import { ok, type Result } from '@/lib/result';
import type { CreateUseCaseDependencies } from '../shared/dependencies';
import { loadDiscoveryAccountAssignment, loadOperationalCreatorProfile } from '../shared/guards';
import { runTransactional } from '../shared/runTransactional';

export interface CreateIdeaInput {
  readonly creatorProfileId: CreatorProfileId;
  /** `null`/omitted — an Idea may live in the cross-account inbox. See domain/discovery/Idea.ts "Account Optionality". */
  readonly creatorAccountId?: CreatorAccountId | null;
  readonly title: string;
  readonly notes?: string | null;
}

export interface CreateIdeaUseCase {
  execute(input: CreateIdeaInput): Promise<Result<Idea, ApplicationError>>;
}

/**
 * `creatorProfileId` must reference an existing, non-archived, non-deleted Profile.
 * `creatorAccountId`, if provided, must belong to that Profile and not be ARCHIVED — PAUSED is
 * explicitly allowed (pausing operations doesn't block collecting ideas). See ../../README.md
 * "Idea/Topic Ownership".
 */
export function createCreateIdeaUseCase(
  unitOfWork: UnitOfWork,
  deps: CreateUseCaseDependencies = {},
): CreateIdeaUseCase {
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

        const idea = createIdea(
          {
            creatorProfileId: input.creatorProfileId,
            creatorAccountId: accountId,
            title: input.title,
            notes: input.notes ?? null,
          },
          deps,
        );
        ctx.repositories.ideas.insert(idea);
        return ok(idea);
      });
    },
  };
}
