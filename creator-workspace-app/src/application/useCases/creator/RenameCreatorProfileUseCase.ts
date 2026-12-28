import { ApplicationError } from '@/application/errors/ApplicationError';
import type { UnitOfWork } from '@/application/transaction/UnitOfWork';
import type { CreatorProfile } from '@/domain/creator/CreatorProfile';
import type { CreatorProfileId } from '@/domain/creator/ids';
import { renameCreatorProfile } from '@/domain/creator/mutations';
import { err, ok, type Result } from '@/lib/result';
import type { MutateUseCaseDependencies } from '../shared/dependencies';
import { loadCreatorProfile, updateMissingError } from '../shared/guards';
import { runTransactional } from '../shared/runTransactional';

export interface RenameCreatorProfileInput {
  readonly creatorProfileId: CreatorProfileId;
  readonly displayName: string;
}

export interface RenameCreatorProfileUseCase {
  execute(input: RenameCreatorProfileInput): Promise<Result<CreatorProfile, ApplicationError>>;
}

/** load -> missing NOT_FOUND -> domain mutation -> repository update -> update-missing CONFLICT. See ../../README.md "Command Use Case Shape". */
export function createRenameCreatorProfileUseCase(
  unitOfWork: UnitOfWork,
  deps: MutateUseCaseDependencies = {},
): RenameCreatorProfileUseCase {
  return {
    async execute(input) {
      return runTransactional(unitOfWork, (ctx) => {
        const loaded = loadCreatorProfile(ctx.repositories.creatorProfiles, input.creatorProfileId);
        if (!loaded.ok) return loaded;

        const updated = renameCreatorProfile(loaded.value, input.displayName, deps);
        if (!ctx.repositories.creatorProfiles.update(updated)) {
          return err(updateMissingError('CreatorProfile'));
        }
        return ok(updated);
      });
    },
  };
}
