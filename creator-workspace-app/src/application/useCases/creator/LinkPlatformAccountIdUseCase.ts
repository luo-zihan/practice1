import { ApplicationError } from '@/application/errors/ApplicationError';
import type { UnitOfWork } from '@/application/transaction/UnitOfWork';
import type { CreatorAccount } from '@/domain/creator/CreatorAccount';
import type { CreatorAccountId } from '@/domain/creator/ids';
import { linkPlatformAccountId } from '@/domain/creator/mutations';
import { err, ok, type Result } from '@/lib/result';
import type { MutateUseCaseDependencies } from '../shared/dependencies';
import { loadCreatorAccount, updateMissingError } from '../shared/guards';
import { runTransactional } from '../shared/runTransactional';

export interface LinkPlatformAccountIdInput {
  readonly creatorAccountId: CreatorAccountId;
  readonly platformAccountId: string;
}

export interface LinkPlatformAccountIdUseCase {
  execute(input: LinkPlatformAccountIdInput): Promise<Result<CreatorAccount, ApplicationError>>;
}

/**
 * Fills `platformAccountId` from `null` only — the domain mutation rejects re-linking an
 * already-linked account (`PLATFORM_ACCOUNT_ID_ALREADY_LINKED`, mapped to CONFLICT). No global
 * uniqueness check across accounts this milestone — scope not yet locked, see ../../README.md
 * "Platform Account Link".
 */
export function createLinkPlatformAccountIdUseCase(
  unitOfWork: UnitOfWork,
  deps: MutateUseCaseDependencies = {},
): LinkPlatformAccountIdUseCase {
  return {
    async execute(input) {
      return runTransactional(unitOfWork, (ctx) => {
        const loaded = loadCreatorAccount(ctx.repositories.creatorAccounts, input.creatorAccountId);
        if (!loaded.ok) return loaded;

        const updated = linkPlatformAccountId(loaded.value, input.platformAccountId, deps);
        if (!ctx.repositories.creatorAccounts.update(updated)) {
          return err(updateMissingError('CreatorAccount'));
        }
        return ok(updated);
      });
    },
  };
}
