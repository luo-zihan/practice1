import { ApplicationError } from '@/application/errors/ApplicationError';
import type { UnitOfWork } from '@/application/transaction/UnitOfWork';
import type { ContentSeries } from '@/domain/content/ContentSeries';
import type { ContentSeriesId } from '@/domain/content/ids';
import { restoreContentSeries } from '@/domain/content/mutations';
import { err, ok, type Result } from '@/lib/result';
import type { MutateUseCaseDependencies } from '../shared/dependencies';
import { loadContentSeries, updateMissingError } from '../shared/guards';
import { runTransactional } from '../shared/runTransactional';

export interface RestoreContentSeriesInput {
  readonly contentSeriesId: ContentSeriesId;
}

export interface RestoreContentSeriesUseCase {
  execute(input: RestoreContentSeriesInput): Promise<Result<ContentSeries, ApplicationError>>;
}

export function createRestoreContentSeriesUseCase(
  unitOfWork: UnitOfWork,
  deps: MutateUseCaseDependencies = {},
): RestoreContentSeriesUseCase {
  return {
    async execute(input) {
      return runTransactional(unitOfWork, (ctx) => {
        const loaded = loadContentSeries(ctx.repositories.contentSeries, input.contentSeriesId);
        if (!loaded.ok) return loaded;

        const updated = restoreContentSeries(loaded.value, deps);
        if (!ctx.repositories.contentSeries.update(updated)) {
          return err(updateMissingError('ContentSeries'));
        }
        return ok(updated);
      });
    },
  };
}
