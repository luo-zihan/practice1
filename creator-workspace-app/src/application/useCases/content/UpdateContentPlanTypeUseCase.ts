import { ApplicationError } from '@/application/errors/ApplicationError';
import type { UnitOfWork } from '@/application/transaction/UnitOfWork';
import type { ContentPlan } from '@/domain/content/ContentPlan';
import type { ContentType } from '@/domain/content/ContentType';
import type { ContentPlanId } from '@/domain/content/ids';
import { updateContentPlanContentType } from '@/domain/content/mutations';
import { err, ok, type Result } from '@/lib/result';
import type { MutateUseCaseDependencies } from '../shared/dependencies';
import { loadContentPlan, updateMissingError } from '../shared/guards';
import { runTransactional } from '../shared/runTransactional';

export interface UpdateContentPlanTypeInput {
  readonly contentPlanId: ContentPlanId;
  readonly contentType: ContentType;
}

export interface UpdateContentPlanTypeUseCase {
  execute(input: UpdateContentPlanTypeInput): Promise<Result<ContentPlan, ApplicationError>>;
}

export function createUpdateContentPlanTypeUseCase(
  unitOfWork: UnitOfWork,
  deps: MutateUseCaseDependencies = {},
): UpdateContentPlanTypeUseCase {
  return {
    async execute(input) {
      return runTransactional(unitOfWork, (ctx) => {
        const loaded = loadContentPlan(ctx.repositories.contentPlans, input.contentPlanId);
        if (!loaded.ok) return loaded;

        const updated = updateContentPlanContentType(loaded.value, input.contentType, deps);
        if (!ctx.repositories.contentPlans.update(updated)) {
          return err(updateMissingError('ContentPlan'));
        }
        return ok(updated);
      });
    },
  };
}
