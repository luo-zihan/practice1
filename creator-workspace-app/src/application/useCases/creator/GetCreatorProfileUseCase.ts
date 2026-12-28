import { ApplicationError } from '@/application/errors/ApplicationError';
import type { UnitOfWork } from '@/application/transaction/UnitOfWork';
import type { CreatorProfile } from '@/domain/creator/CreatorProfile';
import type { CreatorProfileId } from '@/domain/creator/ids';
import type { Result } from '@/lib/result';
import { loadCreatorProfile } from '../shared/guards';
import { runTransactional } from '../shared/runTransactional';

export interface GetCreatorProfileInput {
  readonly creatorProfileId: CreatorProfileId;
}

export interface GetCreatorProfileUseCase {
  execute(input: GetCreatorProfileInput): Promise<Result<CreatorProfile, ApplicationError>>;
}

/** Query use case — repository default visibility (soft-deleted rows excluded); missing/deleted both surface as NOT_FOUND. See ../../README.md "Query Use Cases". */
export function createGetCreatorProfileUseCase(unitOfWork: UnitOfWork): GetCreatorProfileUseCase {
  return {
    async execute(input) {
      return runTransactional(unitOfWork, (ctx) =>
        loadCreatorProfile(ctx.repositories.creatorProfiles, input.creatorProfileId),
      );
    },
  };
}
