// Deliberately violates the i18n/ boundary (imports the database implementation) so
// dependency-boundaries.test.ts can prove the guard actually detects this specific violation.
// This file is test-only fixture code, never imported by production source.
import { getDatabase } from '@/database';

export function badI18nDirectDatabaseUsage() {
  return getDatabase();
}
