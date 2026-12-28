import { ApplicationError } from '@/application/errors/ApplicationError';
import type { UnitOfWork } from '@/application/transaction/UnitOfWork';
import type { TrendTopicId } from '@/domain/discovery/ids';
import { updateTrendExpiry } from '@/domain/discovery/mutations';
import type { TrendTopic } from '@/domain/discovery/TrendTopic';
import { err, ok, type Result } from '@/lib/result';
import type { MutateUseCaseDependencies } from '../shared/dependencies';
import { loadTrendTopic, updateMissingError } from '../shared/guards';
import { runTransactional } from '../shared/runTransactional';

export interface UpdateTrendExpiryInput {
  readonly trendTopicId: TrendTopicId;
  readonly expiresAt: string | null;
}

export interface UpdateTrendExpiryUseCase {
  execute(input: UpdateTrendExpiryInput): Promise<Result<TrendTopic, ApplicationError>>;
}

export function createUpdateTrendExpiryUseCase(
  unitOfWork: UnitOfWork,
  deps: MutateUseCaseDependencies = {},
): UpdateTrendExpiryUseCase {
  return {
    async execute(input) {
      return runTransactional(unitOfWork, (ctx) => {
        const loaded = loadTrendTopic(ctx.repositories.trendTopics, input.trendTopicId);
        if (!loaded.ok) return loaded;

        const updated = updateTrendExpiry(loaded.value, input.expiresAt, deps);
        if (!ctx.repositories.trendTopics.update(updated))
          return err(updateMissingError('TrendTopic'));
        return ok(updated);
      });
    },
  };
}
