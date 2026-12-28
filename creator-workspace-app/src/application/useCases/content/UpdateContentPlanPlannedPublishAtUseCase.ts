import { ApplicationError } from '@/application/errors/ApplicationError';
import type { UnitOfWork } from '@/application/transaction/UnitOfWork';
import type { ContentPlan } from '@/domain/content/ContentPlan';
import type { ContentPlanId } from '@/domain/content/ids';
import { updateContentPlanPlannedPublishAt } from '@/domain/content/mutations';
import { err, ok, type Result } from '@/lib/result';
import type { MutateUseCaseDependencies } from '../shared/dependencies';
import { loadContentPlan, updateMissingError } from '../shared/guards';
import { runTransactional } from '../shared/runTransactional';

export interface UpdateContentPlanPlannedPublishAtInput {
  readonly contentPlanId: ContentPlanId;
  readonly plannedPublishAt: string | null;
}

export interface UpdateContentPlanPlannedPublishAtUseCase {
  execute(
    input: UpdateContentPlanPlannedPublishAtInput,
  ): Promise<Result<ContentPlan, ApplicationError>>;
}

export function createUpdateContentPlanPlannedPublishAtUseCase(
  unitOfWork: UnitOfWork,
  deps: MutateUseCaseDependencies = {},
): UpdateContentPlanPlannedPublishAtUseCase {
  return {
    async execute(input) {
      return runTransactional(unitOfWork, (ctx) => {
        const loaded = loadContentPlan(ctx.repositories.contentPlans, input.contentPlanId);
        if (!loaded.ok) return loaded;

        const updated = updateContentPlanPlannedPublishAt(
          loaded.value,
          input.plannedPublishAt,
          deps,
        );
        if (!ctx.repositories.contentPlans.update(updated)) {
          return err(updateMissingError('ContentPlan'));
        }
        return ok(updated);
      });
    },
  };
}
