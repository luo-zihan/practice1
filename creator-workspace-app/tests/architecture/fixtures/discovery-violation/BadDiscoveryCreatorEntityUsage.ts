// Deliberately violates the domain/discovery/ boundary (imports a creator entity/behavior module
// instead of only the branded id types from creator/ids) so dependency-boundaries.test.ts can
// prove the guard actually detects this specific violation. This file is test-only fixture code,
// never imported by production source.
import { createCreatorProfile } from '@/domain/creator/factories';

export function badDiscoveryCreatorEntityUsage() {
  return createCreatorProfile({ displayName: 'should not import this' });
}
