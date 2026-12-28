import { ApplicationError } from '@/application/errors/ApplicationError';
import type { UnitOfWork } from '@/application/transaction/UnitOfWork';
import type { ContentPlan } from '@/domain/content/ContentPlan';
import type { ContentPlanId } from '@/domain/content/ids';
import { clearContentPlanTopic } from '@/domain/content/mutations';
import { err, ok, type Result } from '@/lib/result';
import type { MutateUseCaseDependencies } from '../shared/dependencies';
import { loadContentPlan, updateMissingError } from '../shared/guards';
import { runTransactional } from '../shared/runTransactional';

export interface ClearContentPlanTopicInput {
  readonly contentPlanId: ContentPlanId;
}

export interface ClearContentPlanTopicUseCase {
  execute(input: ClearContentPlanTopicInput): Promise<Result<ContentPlan, ApplicationError>>;
}

export function createClearContentPlanTopicUseCase(
  unitOfWork: UnitOfWork,
  deps: MutateUseCaseDependencies = {},
): ClearContentPlanTopicUseCase {
  return {
    async execute(input) {
      return runTransactional(unitOfWork, (ctx) => {
        const loaded = loadContentPlan(ctx.repositories.contentPlans, input.contentPlanId);
        if (!loaded.ok) return loaded;

        const updated = clearContentPlanTopic(loaded.value, deps);
        if (!ctx.repositories.contentPlans.update(updated)) {
          return err(updateMissingError('ContentPlan'));
        }
        return ok(updated);
      });
    },
  };
}
