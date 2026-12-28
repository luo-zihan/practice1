// Deliberately violates the domain/content/ boundary (imports a discovery entity/behavior module
// instead of only the branded id types from discovery/ids) so dependency-boundaries.test.ts can
// prove the guard actually detects this specific violation. This file is test-only fixture code,
// never imported by production source.
import { createIdea } from '@/domain/discovery/factories';

export function badContentDiscoveryEntityUsage() {
  return createIdea;
}
