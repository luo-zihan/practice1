import { ApplicationError } from '@/application/errors/ApplicationError';
import type { UnitOfWork } from '@/application/transaction/UnitOfWork';
import type { TrendTopicId } from '@/domain/discovery/ids';
import { renameTrendTopic } from '@/domain/discovery/mutations';
import type { TrendTopic } from '@/domain/discovery/TrendTopic';
import { err, ok, type Result } from '@/lib/result';
import type { MutateUseCaseDependencies } from '../shared/dependencies';
import { loadTrendTopic, updateMissingError } from '../shared/guards';
import { runTransactional } from '../shared/runTransactional';

export interface RenameTrendTopicInput {
  readonly trendTopicId: TrendTopicId;
  readonly title: string;
}

export interface RenameTrendTopicUseCase {
  execute(input: RenameTrendTopicInput): Promise<Result<TrendTopic, ApplicationError>>;
}

export function createRenameTrendTopicUseCase(
  unitOfWork: UnitOfWork,
  deps: MutateUseCaseDependencies = {},
): RenameTrendTopicUseCase {
  return {
    async execute(input) {
      return runTransactional(unitOfWork, (ctx) => {
        const loaded = loadTrendTopic(ctx.repositories.trendTopics, input.trendTopicId);
        if (!loaded.ok) return loaded;

        const updated = renameTrendTopic(loaded.value, input.title, deps);
        if (!ctx.repositories.trendTopics.update(updated))
          return err(updateMissingError('TrendTopic'));
        return ok(updated);
      });
    },
  };
}
