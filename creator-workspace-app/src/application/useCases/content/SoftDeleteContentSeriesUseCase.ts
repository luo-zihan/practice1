import { ApplicationError } from '@/application/errors/ApplicationError';
import type { UnitOfWork } from '@/application/transaction/UnitOfWork';
import type { ContentSeries } from '@/domain/content/ContentSeries';
import type { ContentSeriesId } from '@/domain/content/ids';
import { softDeleteContentSeries } from '@/domain/content/mutations';
import { err, ok, type Result } from '@/lib/result';
import type { MutateUseCaseDependencies } from '../shared/dependencies';
import { loadContentSeries, updateMissingError } from '../shared/guards';
import { runTransactional } from '../shared/runTransactional';

export interface SoftDeleteContentSeriesInput {
  readonly contentSeriesId: ContentSeriesId;
}

export interface SoftDeleteContentSeriesUseCase {
  execute(input: SoftDeleteContentSeriesInput): Promise<Result<ContentSeries, ApplicationError>>;
}

/** Soft-delete only — never cascades to the Series' ContentPlans (historical data retained). */
export function createSoftDeleteContentSeriesUseCase(
  unitOfWork: UnitOfWork,
  deps: MutateUseCaseDependencies = {},
): SoftDeleteContentSeriesUseCase {
  return {
    async execute(input) {
      return runTransactional(unitOfWork, (ctx) => {
        const loaded = loadContentSeries(ctx.repositories.contentSeries, input.contentSeriesId);
        if (!loaded.ok) return loaded;

        const updated = softDeleteContentSeries(loaded.value, deps);
        if (!ctx.repositories.contentSeries.update(updated)) {
          return err(updateMissingError('ContentSeries'));
        }
        return ok(updated);
      });
    },
  };
}
