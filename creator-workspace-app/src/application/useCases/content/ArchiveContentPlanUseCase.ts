import { ApplicationError } from '@/application/errors/ApplicationError';
import type { UnitOfWork } from '@/application/transaction/UnitOfWork';
import type { ContentPlan } from '@/domain/content/ContentPlan';
import type { ContentPlanId } from '@/domain/content/ids';
import { archiveContentPlan } from '@/domain/content/mutations';
import { err, ok, type Result } from '@/lib/result';
import type { MutateUseCaseDependencies } from '../shared/dependencies';
import { loadContentPlan, updateMissingError } from '../shared/guards';
import { runTransactional } from '../shared/runTransactional';

export interface ArchiveContentPlanInput {
  readonly contentPlanId: ContentPlanId;
}

export interface ArchiveContentPlanUseCase {
  execute(input: ArchiveContentPlanInput): Promise<Result<ContentPlan, ApplicationError>>;
}

/** ACTIVE, PAUSED, or CANCELLED -> ARCHIVED; `lifecycleStage` untouched. */
export function createArchiveContentPlanUseCase(
  unitOfWork: UnitOfWork,
  deps: MutateUseCaseDependencies = {},
): ArchiveContentPlanUseCase {
  return {
    async execute(input) {
      return runTransactional(unitOfWork, (ctx) => {
        const loaded = loadContentPlan(ctx.repositories.contentPlans, input.contentPlanId);
        if (!loaded.ok) return loaded;

        const updated = archiveContentPlan(loaded.value, deps);
        if (!ctx.repositories.contentPlans.update(updated)) {
          return err(updateMissingError('ContentPlan'));
        }
        return ok(updated);
      });
    },
  };
}
