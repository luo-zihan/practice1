import { ApplicationError } from '@/application/errors/ApplicationError';
import type { UnitOfWork } from '@/application/transaction/UnitOfWork';
import type { ContentPlan } from '@/domain/content/ContentPlan';
import type { ContentPlanId } from '@/domain/content/ids';
import { softDeleteContentPlan } from '@/domain/content/mutations';
import { err, ok, type Result } from '@/lib/result';
import type { MutateUseCaseDependencies } from '../shared/dependencies';
import { loadContentPlan, updateMissingError } from '../shared/guards';
import { runTransactional } from '../shared/runTransactional';

export interface SoftDeleteContentPlanInput {
  readonly contentPlanId: ContentPlanId;
}

export interface SoftDeleteContentPlanUseCase {
  execute(input: SoftDeleteContentPlanInput): Promise<Result<ContentPlan, ApplicationError>>;
}

/** Soft-delete only — `recordStatus` left as-is, `deletedAt` is the sole signal. */
export function createSoftDeleteContentPlanUseCase(
  unitOfWork: UnitOfWork,
  deps: MutateUseCaseDependencies = {},
): SoftDeleteContentPlanUseCase {
  return {
    async execute(input) {
      return runTransactional(unitOfWork, (ctx) => {
        const loaded = loadContentPlan(ctx.repositories.contentPlans, input.contentPlanId);
        if (!loaded.ok) return loaded;

        const updated = softDeleteContentPlan(loaded.value, deps);
        if (!ctx.repositories.contentPlans.update(updated)) {
          return err(updateMissingError('ContentPlan'));
        }
        return ok(updated);
      });
    },
  };
}
