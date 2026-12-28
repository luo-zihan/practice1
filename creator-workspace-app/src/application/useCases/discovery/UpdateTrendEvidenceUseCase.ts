import { ApplicationError } from '@/application/errors/ApplicationError';
import type { UnitOfWork } from '@/application/transaction/UnitOfWork';
import type { TrendTopicId } from '@/domain/discovery/ids';
import { updateTrendEvidence } from '@/domain/discovery/mutations';
import type { TrendTopic } from '@/domain/discovery/TrendTopic';
import { err, ok, type Result } from '@/lib/result';
import type { MutateUseCaseDependencies } from '../shared/dependencies';
import { loadTrendTopic, updateMissingError } from '../shared/guards';
import { runTransactional } from '../shared/runTransactional';

export interface UpdateTrendEvidenceInput {
  readonly trendTopicId: TrendTopicId;
  readonly evidence: string;
}

export interface UpdateTrendEvidenceUseCase {
  execute(input: UpdateTrendEvidenceInput): Promise<Result<TrendTopic, ApplicationError>>;
}

export function createUpdateTrendEvidenceUseCase(
  unitOfWork: UnitOfWork,
  deps: MutateUseCaseDependencies = {},
): UpdateTrendEvidenceUseCase {
  return {
    async execute(input) {
      return runTransactional(unitOfWork, (ctx) => {
        const loaded = loadTrendTopic(ctx.repositories.trendTopics, input.trendTopicId);
        if (!loaded.ok) return loaded;

        const updated = updateTrendEvidence(loaded.value, input.evidence, deps);
        if (!ctx.repositories.trendTopics.update(updated))
          return err(updateMissingError('TrendTopic'));
        return ok(updated);
      });
    },
  };
}
