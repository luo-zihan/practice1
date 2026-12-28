import { ApplicationError } from '@/application/errors/ApplicationError';
import type { UnitOfWork } from '@/application/transaction/UnitOfWork';
import type { Topic } from '@/domain/discovery/Topic';
import type { TopicId } from '@/domain/discovery/ids';
import { archiveTopic } from '@/domain/discovery/mutations';
import { err, ok, type Result } from '@/lib/result';
import type { MutateUseCaseDependencies } from '../shared/dependencies';
import { loadTopic, updateMissingError } from '../shared/guards';
import { runTransactional } from '../shared/runTransactional';

export interface ArchiveTopicInput {
  readonly topicId: TopicId;
}

export interface ArchiveTopicUseCase {
  execute(input: ArchiveTopicInput): Promise<Result<Topic, ApplicationError>>;
}

export function createArchiveTopicUseCase(
  unitOfWork: UnitOfWork,
  deps: MutateUseCaseDependencies = {},
): ArchiveTopicUseCase {
  return {
    async execute(input) {
      return runTransactional(unitOfWork, (ctx) => {
        const loaded = loadTopic(ctx.repositories.topics, input.topicId);
        if (!loaded.ok) return loaded;

        const updated = archiveTopic(loaded.value, deps);
        if (!ctx.repositories.topics.update(updated)) return err(updateMissingError('Topic'));
        return ok(updated);
      });
    },
  };
}
