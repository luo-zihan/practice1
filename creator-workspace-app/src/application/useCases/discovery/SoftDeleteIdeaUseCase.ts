import { ApplicationError } from '@/application/errors/ApplicationError';
import type { UnitOfWork } from '@/application/transaction/UnitOfWork';
import type { Idea } from '@/domain/discovery/Idea';
import type { IdeaId } from '@/domain/discovery/ids';
import { softDeleteIdea } from '@/domain/discovery/mutations';
import { err, ok, type Result } from '@/lib/result';
import type { MutateUseCaseDependencies } from '../shared/dependencies';
import { loadIdea, updateMissingError } from '../shared/guards';
import { runTransactional } from '../shared/runTransactional';

export interface SoftDeleteIdeaInput {
  readonly ideaId: IdeaId;
}

export interface SoftDeleteIdeaUseCase {
  execute(input: SoftDeleteIdeaInput): Promise<Result<Idea, ApplicationError>>;
}

export function createSoftDeleteIdeaUseCase(
  unitOfWork: UnitOfWork,
  deps: MutateUseCaseDependencies = {},
): SoftDeleteIdeaUseCase {
  return {
    async execute(input) {
      return runTransactional(unitOfWork, (ctx) => {
        const loaded = loadIdea(ctx.repositories.ideas, input.ideaId);
        if (!loaded.ok) return loaded;

        const updated = softDeleteIdea(loaded.value, deps);
        if (!ctx.repositories.ideas.update(updated)) return err(updateMissingError('Idea'));
        return ok(updated);
      });
    },
  };
}
