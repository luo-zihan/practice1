import { ApplicationError } from '@/application/errors/ApplicationError';
import type { UnitOfWork } from '@/application/transaction/UnitOfWork';
import type { CreatorProfileId } from '@/domain/creator/ids';
import type { Topic } from '@/domain/discovery/Topic';
import type { TopicListQuery } from '@/domain/repositories/TopicRepository';
import { ok, type Result } from '@/lib/result';
import { runTransactional } from '../shared/runTransactional';

export interface ListTopicsInput {
  readonly creatorProfileId: CreatorProfileId;
  readonly query?: TopicListQuery;
}

export interface ListTopicsUseCase {
  execute(input: ListTopicsInput): Promise<Result<readonly Topic[], ApplicationError>>;
}

export function createListTopicsUseCase(unitOfWork: UnitOfWork): ListTopicsUseCase {
  return {
    async execute(input) {
      return runTransactional(unitOfWork, (ctx) =>
        ok(ctx.repositories.topics.listByProfile(input.creatorProfileId, input.query)),
      );
    },
  };
}
