import { ApplicationError } from '@/application/errors/ApplicationError';
import type { UnitOfWork } from '@/application/transaction/UnitOfWork';
import type { Topic } from '@/domain/discovery/Topic';
import type { TopicId } from '@/domain/discovery/ids';
import { updateTopicSummary } from '@/domain/discovery/mutations';
import { err, ok, type Result } from '@/lib/result';
import type { MutateUseCaseDependencies } from '../shared/dependencies';
import { loadTopic, updateMissingError } from '../shared/guards';
import { runTransactional } from '../shared/runTransactional';

export interface UpdateTopicSummaryInput {
  readonly topicId: TopicId;
  readonly summary: string | null;
}

export interface UpdateTopicSummaryUseCase {
  execute(input: UpdateTopicSummaryInput): Promise<Result<Topic, ApplicationError>>;
}

export function createUpdateTopicSummaryUseCase(
  unitOfWork: UnitOfWork,
  deps: MutateUseCaseDependencies = {},
): UpdateTopicSummaryUseCase {
  return {
    async execute(input) {
      return runTransactional(unitOfWork, (ctx) => {
        const loaded = loadTopic(ctx.repositories.topics, input.topicId);
        if (!loaded.ok) return loaded;

        const updated = updateTopicSummary(loaded.value, input.summary, deps);
        if (!ctx.repositories.topics.update(updated)) return err(updateMissingError('Topic'));
        return ok(updated);
      });
    },
  };
}
