import { ApplicationError } from '@/application/errors/ApplicationError';
import type { UnitOfWork } from '@/application/transaction/UnitOfWork';
import type { ContentSeries } from '@/domain/content/ContentSeries';
import type { ContentSeriesId } from '@/domain/content/ids';
import { archiveContentSeries } from '@/domain/content/mutations';
import { err, ok, type Result } from '@/lib/result';
import type { MutateUseCaseDependencies } from '../shared/dependencies';
import { loadContentSeries, updateMissingError } from '../shared/guards';
import { runTransactional } from '../shared/runTransactional';

export interface ArchiveContentSeriesInput {
  readonly contentSeriesId: ContentSeriesId;
}

export interface ArchiveContentSeriesUseCase {
  execute(input: ArchiveContentSeriesInput): Promise<Result<ContentSeries, ApplicationError>>;
}

/** Never cascades to the Series' ContentPlans — see ../../README.md "No Cascade". */
export function createArchiveContentSeriesUseCase(
  unitOfWork: UnitOfWork,
  deps: MutateUseCaseDependencies = {},
): ArchiveContentSeriesUseCase {
  return {
    async execute(input) {
      return runTransactional(unitOfWork, (ctx) => {
        const loaded = loadContentSeries(ctx.repositories.contentSeries, input.contentSeriesId);
        if (!loaded.ok) return loaded;

        const updated = archiveContentSeries(loaded.value, deps);
        if (!ctx.repositories.contentSeries.update(updated)) {
          return err(updateMissingError('ContentSeries'));
        }
        return ok(updated);
      });
    },
  };
}
