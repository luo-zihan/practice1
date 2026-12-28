import { ApplicationError } from '@/application/errors/ApplicationError';
import type { UnitOfWork } from '@/application/transaction/UnitOfWork';
import type { CreatorProfileId } from '@/domain/creator/ids';
import type { Idea } from '@/domain/discovery/Idea';
import type { IdeaListQuery } from '@/domain/repositories/IdeaRepository';
import { ok, type Result } from '@/lib/result';
import { runTransactional } from '../shared/runTransactional';

export interface ListIdeasInput {
  readonly creatorProfileId: CreatorProfileId;
  /** Narrow to one account (and/or the cross-account inbox) via `query.creatorAccountId`/`query.includeUnassigned` — see IdeaListQuery. */
  readonly query?: IdeaListQuery;
}

export interface ListIdeasUseCase {
  execute(input: ListIdeasInput): Promise<Result<readonly Idea[], ApplicationError>>;
}

export function createListIdeasUseCase(unitOfWork: UnitOfWork): ListIdeasUseCase {
  return {
    async execute(input) {
      return runTransactional(unitOfWork, (ctx) =>
        ok(ctx.repositories.ideas.listByProfile(input.creatorProfileId, input.query)),
      );
    },
  };
}
