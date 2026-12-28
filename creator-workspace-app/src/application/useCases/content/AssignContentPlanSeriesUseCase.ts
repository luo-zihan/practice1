import { ApplicationError } from '@/application/errors/ApplicationError';
import type { UnitOfWork } from '@/application/transaction/UnitOfWork';
import type { ContentPlan } from '@/domain/content/ContentPlan';
import type { ContentPlanId, ContentSeriesId } from '@/domain/content/ids';
import { assignContentPlanSeries } from '@/domain/content/mutations';
import { err, ok, type Result } from '@/lib/result';
import type { MutateUseCaseDependencies } from '../shared/dependencies';
import {
  loadContentPlan,
  loadContentSeriesForAssignment,
  updateMissingError,
} from '../shared/guards';
import { runTransactional } from '../shared/runTransactional';

export interface AssignContentPlanSeriesInput {
  readonly contentPlanId: ContentPlanId;
  readonly seriesId: ContentSeriesId;
}

export interface AssignContentPlanSeriesUseCase {
  execute(input: AssignContentPlanSeriesInput): Promise<Result<ContentPlan, ApplicationError>>;
}

/** The target Series must belong to the same Profile AND Account as the ContentPlan, and not be archived. */
export function createAssignContentPlanSeriesUseCase(
  unitOfWork: UnitOfWork,
  deps: MutateUseCaseDependencies = {},
): AssignContentPlanSeriesUseCase {
  return {
    async execute(input) {
      return runTransactional(unitOfWork, (ctx) => {
        const loaded = loadContentPlan(ctx.repositories.contentPlans, input.contentPlanId);
        if (!loaded.ok) return loaded;

        const series = loadContentSeriesForAssignment(
          ctx.repositories.contentSeries,
          input.seriesId,
          {
            creatorProfileId: loaded.value.creatorProfileId,
            creatorAccountId: loaded.value.creatorAccountId,
          },
        );
        if (!series.ok) return series;

        const updated = assignContentPlanSeries(loaded.value, input.seriesId, deps);
        if (!ctx.repositories.contentPlans.update(updated)) {
          return err(updateMissingError('ContentPlan'));
        }
        return ok(updated);
      });
    },
  };
}
