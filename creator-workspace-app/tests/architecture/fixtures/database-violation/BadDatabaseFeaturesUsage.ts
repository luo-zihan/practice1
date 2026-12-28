// Deliberately violates the database/ boundary (imports features/) so
// dependency-boundaries.test.ts can prove the guard actually detects this specific violation:
// infrastructure must never know about a specific product feature.
// This file is test-only fixture code, never imported by production source.
import { BaselineScreen } from '@/features/baseline/screens/BaselineScreen';

export function badDatabaseFeaturesUsage() {
  return BaselineScreen;
}
