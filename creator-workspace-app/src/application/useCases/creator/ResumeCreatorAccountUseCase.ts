import { ApplicationError } from '@/application/errors/ApplicationError';
import type { UnitOfWork } from '@/application/transaction/UnitOfWork';
import type { CreatorAccount } from '@/domain/creator/CreatorAccount';
import type { CreatorAccountId } from '@/domain/creator/ids';
import { resumeCreatorAccount } from '@/domain/creator/mutations';
import { err, ok, type Result } from '@/lib/result';
import type { MutateUseCaseDependencies } from '../shared/dependencies';
import { loadCreatorAccount, updateMissingError } from '../shared/guards';
import { runTransactional } from '../shared/runTransactional';

export interface ResumeCreatorAccountInput {
  readonly creatorAccountId: CreatorAccountId;
}

export interface ResumeCreatorAccountUseCase {
  execute(input: ResumeCreatorAccountInput): Promise<Result<CreatorAccount, ApplicationError>>;
}

/** PAUSED -> ACTIVE only. */
export function createResumeCreatorAccountUseCase(
  unitOfWork: UnitOfWork,
  deps: MutateUseCaseDependencies = {},
): ResumeCreatorAccountUseCase {
  return {
    async execute(input) {
      return runTransactional(unitOfWork, (ctx) => {
        const loaded = loadCreatorAccount(ctx.repositories.creatorAccounts, input.creatorAccountId);
        if (!loaded.ok) return loaded;

        const updated = resumeCreatorAccount(loaded.value, deps);
        if (!ctx.repositories.creatorAccounts.update(updated)) {
          return err(updateMissingError('CreatorAccount'));
        }
        return ok(updated);
      });
    },
  };
}
