import { ApplicationError } from '@/application/errors/ApplicationError';
import type { UnitOfWork } from '@/application/transaction/UnitOfWork';
import type { CreatorAccount } from '@/domain/creator/CreatorAccount';
import type { CreatorAccountId } from '@/domain/creator/ids';
import { pauseCreatorAccount } from '@/domain/creator/mutations';
import { err, ok, type Result } from '@/lib/result';
import type { MutateUseCaseDependencies } from '../shared/dependencies';
import { loadCreatorAccount, updateMissingError } from '../shared/guards';
import { runTransactional } from '../shared/runTransactional';

export interface PauseCreatorAccountInput {
  readonly creatorAccountId: CreatorAccountId;
}

export interface PauseCreatorAccountUseCase {
  execute(input: PauseCreatorAccountInput): Promise<Result<CreatorAccount, ApplicationError>>;
}

/** ACTIVE -> PAUSED only; any other current status is rejected by the domain mutation (mapped to INVALID_STATE_TRANSITION). */
export function createPauseCreatorAccountUseCase(
  unitOfWork: UnitOfWork,
  deps: MutateUseCaseDependencies = {},
): PauseCreatorAccountUseCase {
  return {
    async execute(input) {
      return runTransactional(unitOfWork, (ctx) => {
        const loaded = loadCreatorAccount(ctx.repositories.creatorAccounts, input.creatorAccountId);
        if (!loaded.ok) return loaded;

        const updated = pauseCreatorAccount(loaded.value, deps);
        if (!ctx.repositories.creatorAccounts.update(updated)) {
          return err(updateMissingError('CreatorAccount'));
        }
        return ok(updated);
      });
    },
  };
}
