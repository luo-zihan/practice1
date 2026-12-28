import { ApplicationError } from '@/application/errors/ApplicationError';
import type { UnitOfWork } from '@/application/transaction/UnitOfWork';
import type { Idea } from '@/domain/discovery/Idea';
import type { IdeaId } from '@/domain/discovery/ids';
import { renameIdea } from '@/domain/discovery/mutations';
import { err, ok, type Result } from '@/lib/result';
import type { MutateUseCaseDependencies } from '../shared/dependencies';
import { loadIdea, updateMissingError } from '../shared/guards';
import { runTransactional } from '../shared/runTransactional';

export interface RenameIdeaInput {
  readonly ideaId: IdeaId;
  readonly title: string;
}

export interface RenameIdeaUseCase {
  execute(input: RenameIdeaInput): Promise<Result<Idea, ApplicationError>>;
}

export function createRenameIdeaUseCase(
  unitOfWork: UnitOfWork,
  deps: MutateUseCaseDependencies = {},
): RenameIdeaUseCase {
  return {
    async execute(input) {
      return runTransactional(unitOfWork, (ctx) => {
        const loaded = loadIdea(ctx.repositories.ideas, input.ideaId);
        if (!loaded.ok) return loaded;

        const updated = renameIdea(loaded.value, input.title, deps);
        if (!ctx.repositories.ideas.update(updated)) return err(updateMissingError('Idea'));
        return ok(updated);
      });
    },
  };
}
