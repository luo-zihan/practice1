// Deliberately violates the features/ boundary (imports the database implementation directly,
// bypassing ApplicationProvider/useApplication) so dependency-boundaries.test.ts can prove the
// guard actually detects this specific violation. This file is test-only fixture code, never
// imported by production source.
import { getDatabase } from '@/database';

export function badFeatureDirectDatabaseUsage() {
  return getDatabase();
}
