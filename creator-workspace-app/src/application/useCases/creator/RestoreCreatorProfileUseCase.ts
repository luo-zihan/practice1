import { ApplicationError } from '@/application/errors/ApplicationError';
import type { UnitOfWork } from '@/application/transaction/UnitOfWork';
import type { CreatorProfile } from '@/domain/creator/CreatorProfile';
import type { CreatorProfileId } from '@/domain/creator/ids';
import { restoreCreatorProfile } from '@/domain/creator/mutations';
import { err, ok, type Result } from '@/lib/result';
import type { MutateUseCaseDependencies } from '../shared/dependencies';
import { loadCreatorProfile, updateMissingError } from '../shared/guards';
import { runTransactional } from '../shared/runTransactional';

export interface RestoreCreatorProfileInput {
  readonly creatorProfileId: CreatorProfileId;
}

export interface RestoreCreatorProfileUseCase {
  execute(input: RestoreCreatorProfileInput): Promise<Result<CreatorProfile, ApplicationError>>;
}

export function createRestoreCreatorProfileUseCase(
  unitOfWork: UnitOfWork,
  deps: MutateUseCaseDependencies = {},
): RestoreCreatorProfileUseCase {
  return {
    async execute(input) {
      return runTransactional(unitOfWork, (ctx) => {
        const loaded = loadCreatorProfile(ctx.repositories.creatorProfiles, input.creatorProfileId);
        if (!loaded.ok) return loaded;

        const updated = restoreCreatorProfile(loaded.value, deps);
        if (!ctx.repositories.creatorProfiles.update(updated)) {
          return err(updateMissingError('CreatorProfile'));
        }
        return ok(updated);
      });
    },
  };
}
