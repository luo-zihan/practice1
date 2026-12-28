import { ApplicationError } from '@/application/errors/ApplicationError';
import type { UnitOfWork } from '@/application/transaction/UnitOfWork';
import type { ContentPlan } from '@/domain/content/ContentPlan';
import type { ContentPlanId } from '@/domain/content/ids';
import type { Result } from '@/lib/result';
import { loadContentPlan } from '../shared/guards';
import { runTransactional } from '../shared/runTransactional';

export interface GetContentPlanInput {
  readonly contentPlanId: ContentPlanId;
}

export interface GetContentPlanUseCase {
  execute(input: GetContentPlanInput): Promise<Result<ContentPlan, ApplicationError>>;
}

export function createGetContentPlanUseCase(unitOfWork: UnitOfWork): GetContentPlanUseCase {
  return {
    async execute(input) {
      return runTransactional(unitOfWork, (ctx) =>
        loadContentPlan(ctx.repositories.contentPlans, input.contentPlanId),
      );
    },
  };
}
