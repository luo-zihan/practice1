// Deliberately violates the domain/discovery/ boundary (imports React) so
// dependency-boundaries.test.ts can prove the guard actually detects this specific violation.
// This file is test-only fixture code, never imported by production source.
import { useState } from 'react';

export function badDiscoveryReactUsage() {
  const [value] = useState(0);
  return value;
}
