import { ApplicationError } from '@/application/errors/ApplicationError';
import type { UnitOfWork } from '@/application/transaction/UnitOfWork';
import type { CreatorProfile } from '@/domain/creator/CreatorProfile';
import type { CreatorProfileId } from '@/domain/creator/ids';
import { archiveCreatorProfile } from '@/domain/creator/mutations';
import { err, ok, type Result } from '@/lib/result';
import type { MutateUseCaseDependencies } from '../shared/dependencies';
import { loadCreatorProfile, updateMissingError } from '../shared/guards';
import { runTransactional } from '../shared/runTransactional';

export interface ArchiveCreatorProfileInput {
  readonly creatorProfileId: CreatorProfileId;
}

export interface ArchiveCreatorProfileUseCase {
  execute(input: ArchiveCreatorProfileInput): Promise<Result<CreatorProfile, ApplicationError>>;
}

/**
 * Archives a CreatorProfile only — never cascades to its CreatorAccounts/Ideas/Topics. See
 * ../../README.md "No Cascade".
 */
export function createArchiveCreatorProfileUseCase(
  unitOfWork: UnitOfWork,
  deps: MutateUseCaseDependencies = {},
): ArchiveCreatorProfileUseCase {
  return {
    async execute(input) {
      return runTransactional(unitOfWork, (ctx) => {
        const loaded = loadCreatorProfile(ctx.repositories.creatorProfiles, input.creatorProfileId);
        if (!loaded.ok) return loaded;

        const updated = archiveCreatorProfile(loaded.value, deps);
        if (!ctx.repositories.creatorProfiles.update(updated)) {
          return err(updateMissingError('CreatorProfile'));
        }
        return ok(updated);
      });
    },
  };
}
