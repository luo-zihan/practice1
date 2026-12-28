// Deliberately violates the domain/ boundary (imports react + features) so
// dependency-boundaries.test.ts can prove the guard actually detects violations.
// This file is test-only fixture code, never imported by production source.
import { useState } from 'react';
import { BaselineScreen } from '@/features/baseline/screens/BaselineScreen';

export function badDomainPolicy() {
  useState(0);
  return BaselineScreen;
}
