import { ApplicationError } from '@/application/errors/ApplicationError';
import type { UnitOfWork } from '@/application/transaction/UnitOfWork';
import type { TrendTopicId } from '@/domain/discovery/ids';
import { updateTrendSource } from '@/domain/discovery/mutations';
import type { TrendTopic } from '@/domain/discovery/TrendTopic';
import { err, ok, type Result } from '@/lib/result';
import type { MutateUseCaseDependencies } from '../shared/dependencies';
import { loadTrendTopic, updateMissingError } from '../shared/guards';
import { runTransactional } from '../shared/runTransactional';

export interface UpdateTrendSourceInput {
  readonly trendTopicId: TrendTopicId;
  readonly sourceRef: string;
}

export interface UpdateTrendSourceUseCase {
  execute(input: UpdateTrendSourceInput): Promise<Result<TrendTopic, ApplicationError>>;
}

export function createUpdateTrendSourceUseCase(
  unitOfWork: UnitOfWork,
  deps: MutateUseCaseDependencies = {},
): UpdateTrendSourceUseCase {
  return {
    async execute(input) {
      return runTransactional(unitOfWork, (ctx) => {
        const loaded = loadTrendTopic(ctx.repositories.trendTopics, input.trendTopicId);
        if (!loaded.ok) return loaded;

        const updated = updateTrendSource(loaded.value, input.sourceRef, deps);
        if (!ctx.repositories.trendTopics.update(updated))
          return err(updateMissingError('TrendTopic'));
        return ok(updated);
      });
    },
  };
}
