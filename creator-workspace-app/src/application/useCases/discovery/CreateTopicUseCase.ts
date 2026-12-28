import { ApplicationError } from '@/application/errors/ApplicationError';
import type { UnitOfWork } from '@/application/transaction/UnitOfWork';
import type { CreatorAccountId, CreatorProfileId } from '@/domain/creator/ids';
import type { Topic } from '@/domain/discovery/Topic';
import { createTopic } from '@/domain/discovery/factories';
import { ok, type Result } from '@/lib/result';
import type { CreateUseCaseDependencies } from '../shared/dependencies';
import { loadDiscoveryAccountAssignment, loadOperationalCreatorProfile } from '../shared/guards';
import { runTransactional } from '../shared/runTransactional';

export interface CreateTopicInput {
  readonly creatorProfileId: CreatorProfileId;
  readonly creatorAccountId?: CreatorAccountId | null;
  readonly title: string;
  readonly summary?: string | null;
}

export interface CreateTopicUseCase {
  execute(input: CreateTopicInput): Promise<Result<Topic, ApplicationError>>;
}

/** Same ownership rule as CreateIdeaUseCase — see ../../README.md "Idea/Topic Ownership". */
export function createCreateTopicUseCase(
  unitOfWork: UnitOfWork,
  deps: CreateUseCaseDependencies = {},
): CreateTopicUseCase {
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
            'CREATE_TOPIC',
          );
          if (!account.ok) return account;
        }

        const topic = createTopic(
          {
            creatorProfileId: input.creatorProfileId,
            creatorAccountId: accountId,
            title: input.title,
            summary: input.summary ?? null,
          },
          deps,
        );
        ctx.repositories.topics.insert(topic);
        return ok(topic);
      });
    },
  };
}
