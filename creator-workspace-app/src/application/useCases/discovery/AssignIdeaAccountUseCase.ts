import { ApplicationError } from '@/application/errors/ApplicationError';
import type { UnitOfWork } from '@/application/transaction/UnitOfWork';
import type { CreatorAccountId } from '@/domain/creator/ids';
import type { Idea } from '@/domain/discovery/Idea';
import type { IdeaId } from '@/domain/discovery/ids';
import { assignIdeaToCreatorAccount } from '@/domain/discovery/mutations';
import { err, ok, type Result } from '@/lib/result';
import type { MutateUseCaseDependencies } from '../shared/dependencies';
import { loadDiscoveryAccountAssignment, loadIdea, updateMissingError } from '../shared/guards';
import { runTransactional } from '../shared/runTransactional';

export interface AssignIdeaAccountInput {
  readonly ideaId: IdeaId;
  readonly creatorAccountId: CreatorAccountId;
}

export interface AssignIdeaAccountUseCase {
  execute(input: AssignIdeaAccountInput): Promise<Result<Idea, ApplicationError>>;
}

/** The target account must belong to the Idea's own CreatorProfile and not be ARCHIVED (PAUSED allowed). */
export function createAssignIdeaAccountUseCase(
  unitOfWork: UnitOfWork,
  deps: MutateUseCaseDependencies = {},
): AssignIdeaAccountUseCase {
  return {
    async execute(input) {
      return runTransactional(unitOfWork, (ctx) => {
        const loaded = loadIdea(ctx.repositories.ideas, input.ideaId);
        if (!loaded.ok) return loaded;

        const account = loadDiscoveryAccountAssignment(
          ctx.repositories.creatorAccounts,
          input.creatorAccountId,
          loaded.value.creatorProfileId,
        );
        if (!account.ok) return account;

        const updated = assignIdeaToCreatorAccount(loaded.value, input.creatorAccountId, deps);
        if (!ctx.repositories.ideas.update(updated)) return err(updateMissingError('Idea'));
        return ok(updated);
      });
    },
  };
}
