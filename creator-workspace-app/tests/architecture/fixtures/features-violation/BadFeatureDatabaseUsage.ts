// Deliberately violates the features/ boundary (imports the raw expo-sqlite driver) so
// dependency-boundaries.test.ts can prove the guard actually detects this specific violation.
// This file is test-only fixture code, never imported by production source.
import { openDatabaseSync } from 'expo-sqlite';

export function badFeatureDirectSqliteUsage() {
  return openDatabaseSync('should-not-happen.db');
}
