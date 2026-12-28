import { ApplicationError } from '@/application/errors/ApplicationError';
import type { UnitOfWork } from '@/application/transaction/UnitOfWork';
import type { ContentSeries } from '@/domain/content/ContentSeries';
import type { ContentSeriesListQuery } from '@/domain/repositories/ContentSeriesRepository';
import type { CreatorAccountId } from '@/domain/creator/ids';
import { ok, type Result } from '@/lib/result';
import { runTransactional } from '../shared/runTransactional';

export interface ListContentSeriesInput {
  readonly creatorAccountId: CreatorAccountId;
  readonly query?: ContentSeriesListQuery;
}

export interface ListContentSeriesUseCase {
  execute(
    input: ListContentSeriesInput,
  ): Promise<Result<readonly ContentSeries[], ApplicationError>>;
}

export function createListContentSeriesUseCase(unitOfWork: UnitOfWork): ListContentSeriesUseCase {
  return {
    async execute(input) {
      return runTransactional(unitOfWork, (ctx) =>
        ok(ctx.repositories.contentSeries.listByAccount(input.creatorAccountId, input.query)),
      );
    },
  };
}
