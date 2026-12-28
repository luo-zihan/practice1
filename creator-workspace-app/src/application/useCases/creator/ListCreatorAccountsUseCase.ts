import { ApplicationError } from '@/application/errors/ApplicationError';
import type { UnitOfWork } from '@/application/transaction/UnitOfWork';
import type { CreatorAccount } from '@/domain/creator/CreatorAccount';
import type { CreatorProfileId } from '@/domain/creator/ids';
import type { CreatorAccountListQuery } from '@/domain/repositories/CreatorAccountRepository';
import { ok, type Result } from '@/lib/result';
import { runTransactional } from '../shared/runTransactional';

export interface ListCreatorAccountsInput {
  readonly creatorProfileId: CreatorProfileId;
  /** Reuses the repository's own query contract directly — it is already application-safe (no infrastructure types), see ../../README.md "Query Input". */
  readonly query?: CreatorAccountListQuery;
}

export interface ListCreatorAccountsUseCase {
  execute(
    input: ListCreatorAccountsInput,
  ): Promise<Result<readonly CreatorAccount[], ApplicationError>>;
}

export function createListCreatorAccountsUseCase(
  unitOfWork: UnitOfWork,
): ListCreatorAccountsUseCase {
  return {
    async execute(input) {
      return runTransactional(unitOfWork, (ctx) =>
        ok(ctx.repositories.creatorAccounts.listByProfile(input.creatorProfileId, input.query)),
      );
    },
  };
}
