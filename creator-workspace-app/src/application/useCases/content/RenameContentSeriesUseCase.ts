import { ApplicationError } from '@/application/errors/ApplicationError';
import type { UnitOfWork } from '@/application/transaction/UnitOfWork';
import type { ContentSeries } from '@/domain/content/ContentSeries';
import type { ContentSeriesId } from '@/domain/content/ids';
import { renameContentSeries } from '@/domain/content/mutations';
import { err, ok, type Result } from '@/lib/result';
import type { MutateUseCaseDependencies } from '../shared/dependencies';
import { loadContentSeries, updateMissingError } from '../shared/guards';
import { runTransactional } from '../shared/runTransactional';

export interface RenameContentSeriesInput {
  readonly contentSeriesId: ContentSeriesId;
  readonly name: string;
}

export interface RenameContentSeriesUseCase {
  execute(input: RenameContentSeriesInput): Promise<Result<ContentSeries, ApplicationError>>;
}

export function createRenameContentSeriesUseCase(
  unitOfWork: UnitOfWork,
  deps: MutateUseCaseDependencies = {},
): RenameContentSeriesUseCase {
  return {
    async execute(input) {
      return runTransactional(unitOfWork, (ctx) => {
        const loaded = loadContentSeries(ctx.repositories.contentSeries, input.contentSeriesId);
        if (!loaded.ok) return loaded;

        const updated = renameContentSeries(loaded.value, input.name, deps);
        if (!ctx.repositories.contentSeries.update(updated)) {
          return err(updateMissingError('ContentSeries'));
        }
        return ok(updated);
      });
    },
  };
}
