import { ApplicationError } from '@/application/errors/ApplicationError';
import type { UnitOfWork } from '@/application/transaction/UnitOfWork';
import type { ContentPlan } from '@/domain/content/ContentPlan';
import type { ContentPlanId } from '@/domain/content/ids';
import { restoreContentPlan } from '@/domain/content/mutations';
import { err, ok, type Result } from '@/lib/result';
import type { MutateUseCaseDependencies } from '../shared/dependencies';
import { loadContentPlan, updateMissingError } from '../shared/guards';
import { runTransactional } from '../shared/runTransactional';

export interface RestoreContentPlanInput {
  readonly contentPlanId: ContentPlanId;
}

export interface RestoreContentPlanUseCase {
  execute(input: RestoreContentPlanInput): Promise<Result<ContentPlan, ApplicationError>>;
}

/** ARCHIVED -> ACTIVE only — never restores the prior PAUSED/CANCELLED state. */
export function createRestoreContentPlanUseCase(
  unitOfWork: UnitOfWork,
  deps: MutateUseCaseDependencies = {},
): RestoreContentPlanUseCase {
  return {
    async execute(input) {
      return runTransactional(unitOfWork, (ctx) => {
        const loaded = loadContentPlan(ctx.repositories.contentPlans, input.contentPlanId);
        if (!loaded.ok) return loaded;

        const updated = restoreContentPlan(loaded.value, deps);
        if (!ctx.repositories.contentPlans.update(updated)) {
          return err(updateMissingError('ContentPlan'));
        }
        return ok(updated);
      });
    },
  };
}
