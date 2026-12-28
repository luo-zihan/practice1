import { ApplicationError } from '@/application/errors/ApplicationError';
import type { UnitOfWork } from '@/application/transaction/UnitOfWork';
import type { ContentPlan } from '@/domain/content/ContentPlan';
import type { ContentPlanId } from '@/domain/content/ids';
import { resumeContentPlan } from '@/domain/content/mutations';
import { err, ok, type Result } from '@/lib/result';
import type { MutateUseCaseDependencies } from '../shared/dependencies';
import { loadContentPlan, updateMissingError } from '../shared/guards';
import { runTransactional } from '../shared/runTransactional';

export interface ResumeContentPlanInput {
  readonly contentPlanId: ContentPlanId;
}

export interface ResumeContentPlanUseCase {
  execute(input: ResumeContentPlanInput): Promise<Result<ContentPlan, ApplicationError>>;
}

/** PAUSED -> ACTIVE only; `lifecycleStage` untouched. */
export function createResumeContentPlanUseCase(
  unitOfWork: UnitOfWork,
  deps: MutateUseCaseDependencies = {},
): ResumeContentPlanUseCase {
  return {
    async execute(input) {
      return runTransactional(unitOfWork, (ctx) => {
        const loaded = loadContentPlan(ctx.repositories.contentPlans, input.contentPlanId);
        if (!loaded.ok) return loaded;

        const updated = resumeContentPlan(loaded.value, deps);
        if (!ctx.repositories.contentPlans.update(updated)) {
          return err(updateMissingError('ContentPlan'));
        }
        return ok(updated);
      });
    },
  };
}
