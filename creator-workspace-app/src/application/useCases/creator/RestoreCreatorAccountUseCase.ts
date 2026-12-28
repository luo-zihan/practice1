import { ApplicationError } from '@/application/errors/ApplicationError';
import type { UnitOfWork } from '@/application/transaction/UnitOfWork';
import type { CreatorAccount } from '@/domain/creator/CreatorAccount';
import type { CreatorAccountId } from '@/domain/creator/ids';
import { restoreCreatorAccount } from '@/domain/creator/mutations';
import { err, ok, type Result } from '@/lib/result';
import type { MutateUseCaseDependencies } from '../shared/dependencies';
import { loadCreatorAccount, updateMissingError } from '../shared/guards';
import { runTransactional } from '../shared/runTransactional';

export interface RestoreCreatorAccountInput {
  readonly creatorAccountId: CreatorAccountId;
}

export interface RestoreCreatorAccountUseCase {
  execute(input: RestoreCreatorAccountInput): Promise<Result<CreatorAccount, ApplicationError>>;
}

/** ARCHIVED -> ACTIVE only — never restores to the prior PAUSED state. */
export function createRestoreCreatorAccountUseCase(
  unitOfWork: UnitOfWork,
  deps: MutateUseCaseDependencies = {},
): RestoreCreatorAccountUseCase {
  return {
    async execute(input) {
      return runTransactional(unitOfWork, (ctx) => {
        const loaded = loadCreatorAccount(ctx.repositories.creatorAccounts, input.creatorAccountId);
        if (!loaded.ok) return loaded;

        const updated = restoreCreatorAccount(loaded.value, deps);
        if (!ctx.repositories.creatorAccounts.update(updated)) {
          return err(updateMissingError('CreatorAccount'));
        }
        return ok(updated);
      });
    },
  };
}
