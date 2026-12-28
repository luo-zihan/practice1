import { ApplicationError } from '@/application/errors/ApplicationError';
import type { UnitOfWork } from '@/application/transaction/UnitOfWork';
import type { ContentSeries } from '@/domain/content/ContentSeries';
import type { ContentSeriesId } from '@/domain/content/ids';
import { updateContentSeriesDescription } from '@/domain/content/mutations';
import { err, ok, type Result } from '@/lib/result';
import type { MutateUseCaseDependencies } from '../shared/dependencies';
import { loadContentSeries, updateMissingError } from '../shared/guards';
import { runTransactional } from '../shared/runTransactional';

export interface UpdateContentSeriesDescriptionInput {
  readonly contentSeriesId: ContentSeriesId;
  readonly description: string | null;
}

export interface UpdateContentSeriesDescriptionUseCase {
  execute(
    input: UpdateContentSeriesDescriptionInput,
  ): Promise<Result<ContentSeries, ApplicationError>>;
}

export function createUpdateContentSeriesDescriptionUseCase(
  unitOfWork: UnitOfWork,
  deps: MutateUseCaseDependencies = {},
): UpdateContentSeriesDescriptionUseCase {
  return {
    async execute(input) {
      return runTransactional(unitOfWork, (ctx) => {
        const loaded = loadContentSeries(ctx.repositories.contentSeries, input.contentSeriesId);
        if (!loaded.ok) return loaded;

        const updated = updateContentSeriesDescription(loaded.value, input.description, deps);
        if (!ctx.repositories.contentSeries.update(updated)) {
          return err(updateMissingError('ContentSeries'));
        }
        return ok(updated);
      });
    },
  };
}
