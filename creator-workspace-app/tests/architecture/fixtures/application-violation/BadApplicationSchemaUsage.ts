// Deliberately violates the application/ boundary (imports a Drizzle table definition directly)
// so dependency-boundaries.test.ts can prove the guard actually detects this specific
// P5.5 violation. This file is test-only fixture code, never imported by production source —
// application code depends on domain repository interfaces, never on `@/database/schema` tables.
import { contentPlans } from '@/database/schema/contentSchema';

export function badApplicationSchemaUsage() {
  return contentPlans;
}
