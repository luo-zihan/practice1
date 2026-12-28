// Deliberately violates the domain/ boundary (imports a business Drizzle table definition) so
// dependency-boundaries.test.ts can prove the guard actually detects this specific P5.5
// violation, not just infrastructure/metadata schema. This file is test-only fixture code, never
// imported by production source.
import { contentPlans } from '@/database/schema/contentSchema';

export function badDomainSchemaUsage() {
  return contentPlans;
}
