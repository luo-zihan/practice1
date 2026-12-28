import { ApplicationError } from '@/application/errors/ApplicationError';
import type { UnitOfWork } from '@/application/transaction/UnitOfWork';
import type { Topic } from '@/domain/discovery/Topic';
import type { TopicId } from '@/domain/discovery/ids';
import { restoreTopic } from '@/domain/discovery/mutations';
import { err, ok, type Result } from '@/lib/result';
import type { MutateUseCaseDependencies } from '../shared/dependencies';
import { loadTopic, updateMissingError } from '../shared/guards';
import { runTransactional } from '../shared/runTransactional';

export interface RestoreTopicInput {
  readonly topicId: TopicId;
}

export interface RestoreTopicUseCase {
  execute(input: RestoreTopicInput): Promise<Result<Topic, ApplicationError>>;
}

export function createRestoreTopicUseCase(
  unitOfWork: UnitOfWork,
  deps: MutateUseCaseDependencies = {},
): RestoreTopicUseCase {
  return {
    async execute(input) {
      return runTransactional(unitOfWork, (ctx) => {
        const loaded = loadTopic(ctx.repositories.topics, input.topicId);
        if (!loaded.ok) return loaded;

        const updated = restoreTopic(loaded.value, deps);
        if (!ctx.repositories.topics.update(updated)) return err(updateMissingError('Topic'));
        return ok(updated);
      });
    },
  };
}
