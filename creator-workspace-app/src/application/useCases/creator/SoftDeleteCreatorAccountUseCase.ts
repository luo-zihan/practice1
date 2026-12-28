import { ApplicationError } from '@/application/errors/ApplicationError';
import type { UnitOfWork } from '@/application/transaction/UnitOfWork';
import type { CreatorAccount } from '@/domain/creator/CreatorAccount';
import type { CreatorAccountId } from '@/domain/creator/ids';
import { softDeleteCreatorAccount } from '@/domain/creator/mutations';
import { err, ok, type Result } from '@/lib/result';
import type { MutateUseCaseDependencies } from '../shared/dependencies';
import { loadCreatorAccount, updateMissingError } from '../shared/guards';
import { runTransactional } from '../shared/runTransactional';

export interface SoftDeleteCreatorAccountInput {
  readonly creatorAccountId: CreatorAccountId;
}

export interface SoftDeleteCreatorAccountUseCase {
  execute(input: SoftDeleteCreatorAccountInput): Promise<Result<CreatorAccount, ApplicationError>>;
}

/** Soft-delete only — never cascades to the account's ContentSeries/ContentPlans/Ideas/Topics (historical data retained, see ../../README.md "No Cascade"). */
export function createSoftDeleteCreatorAccountUseCase(
  unitOfWork: UnitOfWork,
  deps: MutateUseCaseDependencies = {},
): SoftDeleteCreatorAccountUseCase {
  return {
    async execute(input) {
      return runTransactional(unitOfWork, (ctx) => {
        const loaded = loadCreatorAccount(ctx.repositories.creatorAccounts, input.creatorAccountId);
        if (!loaded.ok) return loaded;

        const updated = softDeleteCreatorAccount(loaded.value, deps);
        if (!ctx.repositories.creatorAccounts.update(updated)) {
          return err(updateMissingError('CreatorAccount'));
        }
        return ok(updated);
      });
    },
  };
}
