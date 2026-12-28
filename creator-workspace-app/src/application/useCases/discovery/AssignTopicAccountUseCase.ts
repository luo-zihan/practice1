import { ApplicationError } from '@/application/errors/ApplicationError';
import type { UnitOfWork } from '@/application/transaction/UnitOfWork';
import type { CreatorAccountId } from '@/domain/creator/ids';
import type { Topic } from '@/domain/discovery/Topic';
import type { TopicId } from '@/domain/discovery/ids';
import { assignTopicToCreatorAccount } from '@/domain/discovery/mutations';
import { err, ok, type Result } from '@/lib/result';
import type { MutateUseCaseDependencies } from '../shared/dependencies';
import { loadDiscoveryAccountAssignment, loadTopic, updateMissingError } from '../shared/guards';
import { runTransactional } from '../shared/runTransactional';

export interface AssignTopicAccountInput {
  readonly topicId: TopicId;
  readonly creatorAccountId: CreatorAccountId;
}

export interface AssignTopicAccountUseCase {
  execute(input: AssignTopicAccountInput): Promise<Result<Topic, ApplicationError>>;
}

/** The target account must belong to the Topic's own CreatorProfile and not be ARCHIVED (PAUSED allowed). */
export function createAssignTopicAccountUseCase(
  unitOfWork: UnitOfWork,
  deps: MutateUseCaseDependencies = {},
): AssignTopicAccountUseCase {
  return {
    async execute(input) {
      return runTransactional(unitOfWork, (ctx) => {
        const loaded = loadTopic(ctx.repositories.topics, input.topicId);
        if (!loaded.ok) return loaded;

        const account = loadDiscoveryAccountAssignment(
          ctx.repositories.creatorAccounts,
          input.creatorAccountId,
          loaded.value.creatorProfileId,
        );
        if (!account.ok) return account;

        const updated = assignTopicToCreatorAccount(loaded.value, input.creatorAccountId, deps);
        if (!ctx.repositories.topics.update(updated)) return err(updateMissingError('Topic'));
        return ok(updated);
      });
    },
  };
}
