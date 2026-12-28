// Deliberately violates the features/ boundary (imports the composition root directly, instead
// of going through ApplicationProvider/useApplication) so dependency-boundaries.test.ts can prove
// the guard actually detects this specific violation. This file is test-only fixture code, never
// imported by production source.
import { createApplication } from '@/application/createApplication';

export function badFeatureDirectCompositionUsage() {
  return createApplication;
}
