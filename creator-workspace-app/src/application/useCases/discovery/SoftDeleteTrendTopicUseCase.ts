import { ApplicationError } from '@/application/errors/ApplicationError';
import type { UnitOfWork } from '@/application/transaction/UnitOfWork';
import type { TrendTopicId } from '@/domain/discovery/ids';
import { softDeleteTrendTopic } from '@/domain/discovery/mutations';
import type { TrendTopic } from '@/domain/discovery/TrendTopic';
import { err, ok, type Result } from '@/lib/result';
import type { MutateUseCaseDependencies } from '../shared/dependencies';
import { loadTrendTopic, updateMissingError } from '../shared/guards';
import { runTransactional } from '../shared/runTransactional';

export interface SoftDeleteTrendTopicInput {
  readonly trendTopicId: TrendTopicId;
}

export interface SoftDeleteTrendTopicUseCase {
  execute(input: SoftDeleteTrendTopicInput): Promise<Result<TrendTopic, ApplicationError>>;
}

export function createSoftDeleteTrendTopicUseCase(
  unitOfWork: UnitOfWork,
  deps: MutateUseCaseDependencies = {},
): SoftDeleteTrendTopicUseCase {
  return {
    async execute(input) {
      return runTransactional(unitOfWork, (ctx) => {
        const loaded = loadTrendTopic(ctx.repositories.trendTopics, input.trendTopicId);
        if (!loaded.ok) return loaded;

        const updated = softDeleteTrendTopic(loaded.value, deps);
        if (!ctx.repositories.trendTopics.update(updated))
          return err(updateMissingError('TrendTopic'));
        return ok(updated);
      });
    },
  };
}
