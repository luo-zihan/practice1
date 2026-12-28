// Deliberately violates the features/ boundary (imports a domain repository interface directly,
// bypassing ApplicationProvider/useApplication) so dependency-boundaries.test.ts can prove the
// guard actually detects this specific P5.6 violation. This file is test-only fixture code,
// never imported by production source.
import type { ContentPlanRepository } from '@/domain/repositories/ContentPlanRepository';

export function badFeatureRepositoryUsage(repository: ContentPlanRepository) {
  return repository.getById;
}
