import { ApplicationError } from '@/application/errors/ApplicationError';
import type { UnitOfWork } from '@/application/transaction/UnitOfWork';
import type { CreatorProfile } from '@/domain/creator/CreatorProfile';
import type { CreatorProfileId } from '@/domain/creator/ids';
import { softDeleteCreatorProfile } from '@/domain/creator/mutations';
import { err, ok, type Result } from '@/lib/result';
import type { MutateUseCaseDependencies } from '../shared/dependencies';
import { loadCreatorProfile, updateMissingError } from '../shared/guards';
import { runTransactional } from '../shared/runTransactional';

export interface SoftDeleteCreatorProfileInput {
  readonly creatorProfileId: CreatorProfileId;
}

export interface SoftDeleteCreatorProfileUseCase {
  execute(input: SoftDeleteCreatorProfileInput): Promise<Result<CreatorProfile, ApplicationError>>;
}

/** Soft-delete only — never cascades to CreatorAccounts/Ideas/Topics (see ../../README.md "No Cascade"). Deleting an already-deleted profile is rejected by the domain mutation's own guard, mapped to ENTITY_DELETED. */
export function createSoftDeleteCreatorProfileUseCase(
  unitOfWork: UnitOfWork,
  deps: MutateUseCaseDependencies = {},
): SoftDeleteCreatorProfileUseCase {
  return {
    async execute(input) {
      return runTransactional(unitOfWork, (ctx) => {
        const loaded = loadCreatorProfile(ctx.repositories.creatorProfiles, input.creatorProfileId);
        if (!loaded.ok) return loaded;

        const updated = softDeleteCreatorProfile(loaded.value, deps);
        if (!ctx.repositories.creatorProfiles.update(updated)) {
          return err(updateMissingError('CreatorProfile'));
        }
        return ok(updated);
      });
    },
  };
}
