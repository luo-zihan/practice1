import { describe, expect, it } from 'vitest';
import { CONTENT_LIFECYCLE_STAGES, type ContentLifecycleStage } from '@/domain/content/ContentPlan';
import { evaluateLifecycleTruthAvailability } from '@/domain/policies/lifecyclePolicies';

const NON_GATED_STAGES = CONTENT_LIFECYCLE_STAGES.filter(
  (stage): stage is Exclude<ContentLifecycleStage, 'PUBLISHED' | 'REVIEWED'> =>
    stage !== 'PUBLISHED' && stage !== 'REVIEWED',
);

describe('evaluateLifecycleTruthAvailability (P5.8) — PUBLISHED/REVIEWED truth-source availability', () => {
  it('denies PUBLISHED unconditionally with PUBLICATION_RECORD_UNAVAILABLE', () => {
    const decision = evaluateLifecycleTruthAvailability('PUBLISHED');
    expect(decision).toEqual({ allowed: false, reason: 'PUBLICATION_RECORD_UNAVAILABLE' });
  });

  it('denies REVIEWED unconditionally with REVIEW_VERSION_UNAVAILABLE', () => {
    const decision = evaluateLifecycleTruthAvailability('REVIEWED');
    expect(decision).toEqual({ allowed: false, reason: 'REVIEW_VERSION_UNAVAILABLE' });
  });

  it.each(NON_GATED_STAGES)('allows every other stage (%s)', (stage) => {
    const decision = evaluateLifecycleTruthAvailability(stage);
    expect(decision.allowed).toBe(true);
  });
});
