import { ApplicationError } from '@/application/errors/ApplicationError';
import type { UnitOfWork } from '@/application/transaction/UnitOfWork';
import type { ContentPlan } from '@/domain/content/ContentPlan';
import type { ContentPlanListQuery } from '@/domain/repositories/ContentPlanRepository';
import type { CreatorAccountId } from '@/domain/creator/ids';
import { ok, type Result } from '@/lib/result';
import { runTransactional } from '../shared/runTransactional';

export interface ListContentPlansInput {
  readonly creatorAccountId: CreatorAccountId;
  readonly query?: ContentPlanListQuery;
}

export interface ListContentPlansUseCase {
  execute(input: ListContentPlansInput): Promise<Result<readonly ContentPlan[], ApplicationError>>;
}

export function createListContentPlansUseCase(unitOfWork: UnitOfWork): ListContentPlansUseCase {
  return {
    async execute(input) {
      return runTransactional(unitOfWork, (ctx) =>
        ok(ctx.repositories.contentPlans.listByAccount(input.creatorAccountId, input.query)),
      );
    },
  };
}
