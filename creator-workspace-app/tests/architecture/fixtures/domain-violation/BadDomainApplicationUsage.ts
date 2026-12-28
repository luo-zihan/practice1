// Deliberately violates the domain/ boundary (imports application/) so
// dependency-boundaries.test.ts can prove the guard actually detects this specific violation:
// domain must never depend on the layer that depends on it.
// This file is test-only fixture code, never imported by production source.
import { createApplicationServices } from '@/application/createApplicationServices';

export function badDomainApplicationUsage() {
  return createApplicationServices;
}
