import { ApplicationError } from '@/application/errors/ApplicationError';
import type { UnitOfWork } from '@/application/transaction/UnitOfWork';
import type { CreatorAccount } from '@/domain/creator/CreatorAccount';
import type { CreatorAccountId } from '@/domain/creator/ids';
import { archiveCreatorAccount } from '@/domain/creator/mutations';
import { err, ok, type Result } from '@/lib/result';
import type { MutateUseCaseDependencies } from '../shared/dependencies';
import { loadCreatorAccount, updateMissingError } from '../shared/guards';
import { runTransactional } from '../shared/runTransactional';

export interface ArchiveCreatorAccountInput {
  readonly creatorAccountId: CreatorAccountId;
}

export interface ArchiveCreatorAccountUseCase {
  execute(input: ArchiveCreatorAccountInput): Promise<Result<CreatorAccount, ApplicationError>>;
}

/** ACTIVE or PAUSED -> ARCHIVED. Never cascades to the account's ContentSeries/ContentPlans/Ideas/Topics — see ../../README.md "No Cascade". */
export function createArchiveCreatorAccountUseCase(
  unitOfWork: UnitOfWork,
  deps: MutateUseCaseDependencies = {},
): ArchiveCreatorAccountUseCase {
  return {
    async execute(input) {
      return runTransactional(unitOfWork, (ctx) => {
        const loaded = loadCreatorAccount(ctx.repositories.creatorAccounts, input.creatorAccountId);
        if (!loaded.ok) return loaded;

        const updated = archiveCreatorAccount(loaded.value, deps);
        if (!ctx.repositories.creatorAccounts.update(updated)) {
          return err(updateMissingError('CreatorAccount'));
        }
        return ok(updated);
      });
    },
  };
}
