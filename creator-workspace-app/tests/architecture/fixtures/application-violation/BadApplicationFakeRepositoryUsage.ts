// Deliberately violates the application/ boundary (imports a testing Fake repository into
// production-shaped code) so dependency-boundaries.test.ts can prove the guard actually detects
// this specific P5.6 violation — Fakes belong in tests only, never in production composition
// (real wiring uses the Sqlite* implementations via createApplication.ts). This file is
// test-only fixture code, never imported by production source.
import { FakeContentPlanRepository } from '@/domain/repositories/testing/FakeContentPlanRepository';

export function badApplicationFakeRepositoryUsage() {
  return new FakeContentPlanRepository();
}
