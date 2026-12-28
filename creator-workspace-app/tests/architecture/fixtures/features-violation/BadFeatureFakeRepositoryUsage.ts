// Deliberately violates the features/ boundary (imports a testing Fake repository into
// production-shaped code) so dependency-boundaries.test.ts can prove the guard actually detects
// this specific P5.6 violation — Fakes must never reach production Feature/application
// composition, only tests. This file is test-only fixture code, never imported by production
// source.
import { FakeContentPlanRepository } from '@/domain/repositories/testing/FakeContentPlanRepository';

export function badFeatureFakeRepositoryUsage() {
  return new FakeContentPlanRepository();
}
