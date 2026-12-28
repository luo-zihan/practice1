import { ApplicationError } from '@/application/errors/ApplicationError';
import type { UnitOfWork } from '@/application/transaction/UnitOfWork';
import type { CreatorProfileId } from '@/domain/creator/ids';
import type { TrendTopic } from '@/domain/discovery/TrendTopic';
import type { ListRecentTrendTopicsQuery } from '@/domain/repositories/TrendTopicRepository';
import { ok, type Result } from '@/lib/result';
import { runTransactional } from '../shared/runTransactional';

export interface ListTrendTopicsInput {
  readonly creatorProfileId: CreatorProfileId;
  /** Forwarded to `TrendTopicRepository.listRecent()` — `notExpiredAt`/`observedAfter` stay a query-time filter, never a persisted "is this expired" field. See ../../README.md "Trend Expiration". */
  readonly query?: ListRecentTrendTopicsQuery;
}

export interface ListTrendTopicsUseCase {
  execute(input: ListTrendTopicsInput): Promise<Result<readonly TrendTopic[], ApplicationError>>;
}

export function createListTrendTopicsUseCase(unitOfWork: UnitOfWork): ListTrendTopicsUseCase {
  return {
    async execute(input) {
      return runTransactional(unitOfWork, (ctx) =>
        ok(ctx.repositories.trendTopics.listRecent(input.creatorProfileId, input.query)),
      );
    },
  };
}
