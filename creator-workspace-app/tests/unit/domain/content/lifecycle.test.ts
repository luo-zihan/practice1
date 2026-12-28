import { describe, expect, it } from 'vitest';
import type { Clock } from '@/lib/clock';
import { toCreatorAccountId, toCreatorProfileId } from '@/domain/creator/ids';
import {
  CONTENT_LIFECYCLE_STAGES,
  type ContentLifecycleStage,
  type ContentPlan,
  type ContentRecordStatus,
} from '@/domain/content/ContentPlan';
import { rehydrateContentPlan, type ContentPlanSnapshot } from '@/domain/content/factories';
import {
  archiveContentPlan,
  cancelContentPlan,
  pauseContentPlan,
  restoreContentPlan,
  resumeContentPlan,
} from '@/domain/content/mutations';
import {
  canTransitionContentLifecycle,
  ContentLifecycleTransitionError,
  transitionContentLifecycle,
} from '@/domain/content/lifecycle';

const PROFILE_ID = toCreatorProfileId('11111111-1111-4111-8111-111111111111');
const ACCOUNT_ID = toCreatorAccountId('22222222-2222-4222-8222-222222222222');
const FIXED_ID = '33333333-3333-4333-8333-333333333333';

function fakeClock(...times: string[]): Clock {
  let index = 0;
  return { now: () => times[Math.min(index++, times.length - 1)] as string };
}

function validSnapshot(overrides: Partial<ContentPlanSnapshot> = {}): ContentPlanSnapshot {
  return {
    id: FIXED_ID,
    creatorProfileId: PROFILE_ID,
    creatorAccountId: ACCOUNT_ID,
    seriesId: null,
    topicId: null,
    title: 'Plan title',
    contentType: 'SHORT_VIDEO',
    plannedPublishAt: null,
    lifecycleStage: 'PLANNING',
    recordStatus: 'ACTIVE',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    archivedAt: null,
    deletedAt: null,
    ...overrides,
  };
}

// `rehydrateContentPlan` never replays transition history (see factories.ts's doc comment on
// `toContentLifecycleStage`) — it only checks the persisted value is a recognized stage. That
// makes it the correct tool for building a plan fixture "already at" an arbitrary stage in tests,
// without needing to walk the full transition graph from PLANNING every time.
function planAtStage(
  lifecycleStage: ContentLifecycleStage,
  overrides: Partial<ContentPlanSnapshot> = {},
): ContentPlan {
  return rehydrateContentPlan(validSnapshot({ lifecycleStage, ...overrides }));
}

const FULLY_UNLOCKED_CONTEXT = { hasValidPublicationRecord: true, hasCompletedReviewVersion: true };

// Independent transcription of the canonical transition graph (spec section XXVI) — deliberately
// NOT imported from lifecycle.ts, so this test proves the implementation matches the spec rather
// than trivially agreeing with itself.
const EXPECTED_EDGES: Readonly<Record<ContentLifecycleStage, readonly ContentLifecycleStage[]>> = {
  IDEA: ['PLANNING'],
  PLANNING: ['SCRIPTING'],
  SCRIPTING: ['PLANNING', 'READY_TO_SHOOT'],
  READY_TO_SHOOT: ['SCRIPTING', 'SHOOTING'],
  SHOOTING: ['SCRIPTING', 'READY_TO_SHOOT', 'READY_TO_EDIT'],
  READY_TO_EDIT: ['SCRIPTING', 'READY_TO_SHOOT', 'SHOOTING', 'EDITING'],
  EDITING: ['SCRIPTING', 'SHOOTING', 'READY_TO_EDIT', 'READY_TO_PUBLISH'],
  READY_TO_PUBLISH: [
    'PLANNING',
    'SCRIPTING',
    'READY_TO_SHOOT',
    'SHOOTING',
    'READY_TO_EDIT',
    'EDITING',
    'PUBLISHED',
  ],
  PUBLISHED: [
    'PLANNING',
    'SCRIPTING',
    'READY_TO_SHOOT',
    'SHOOTING',
    'READY_TO_EDIT',
    'EDITING',
    'READY_TO_PUBLISH',
    'REVIEWED',
  ],
  REVIEWED: [
    'PLANNING',
    'SCRIPTING',
    'READY_TO_SHOOT',
    'SHOOTING',
    'READY_TO_EDIT',
    'EDITING',
    'READY_TO_PUBLISH',
    'PUBLISHED',
  ],
};

interface MatrixCase {
  readonly from: ContentLifecycleStage;
  readonly to: ContentLifecycleStage;
  readonly expected: 'ALLOWED' | 'REJECTED';
}

const MATRIX_CASES: readonly MatrixCase[] = CONTENT_LIFECYCLE_STAGES.flatMap((from) =>
  CONTENT_LIFECYCLE_STAGES.map((to) => ({
    from,
    to,
    expected: (EXPECTED_EDGES[from].includes(to) ? 'ALLOWED' : 'REJECTED') as
      'ALLOWED' | 'REJECTED',
  })),
);

describe('canTransitionContentLifecycle: full 10x10 matrix exhaustiveness', () => {
  it.each(MATRIX_CASES)('$from -> $to is $expected', ({ from, to, expected }) => {
    expect(canTransitionContentLifecycle(from, to)).toBe(expected === 'ALLOWED');
  });

  it('the matrix has exactly 40 allowed edges and 60 rejected pairs (100 total, 10x10)', () => {
    const allowed = MATRIX_CASES.filter((c) => c.expected === 'ALLOWED');
    const rejected = MATRIX_CASES.filter((c) => c.expected === 'REJECTED');
    expect(MATRIX_CASES).toHaveLength(100);
    expect(allowed).toHaveLength(40);
    expect(rejected).toHaveLength(60);
  });
});

describe('canTransitionContentLifecycle: same-stage and structural rules', () => {
  it('same-stage is never a valid transition, for every stage', () => {
    for (const stage of CONTENT_LIFECYCLE_STAGES) {
      expect(canTransitionContentLifecycle(stage, stage)).toBe(false);
    }
  });

  it('nothing transitions back into IDEA — it has no incoming edges', () => {
    for (const from of CONTENT_LIFECYCLE_STAGES) {
      if (from === 'IDEA') continue;
      expect(canTransitionContentLifecycle(from, 'IDEA')).toBe(false);
    }
  });

  it('IDEA has exactly one outgoing edge: to PLANNING', () => {
    expect(canTransitionContentLifecycle('IDEA', 'PLANNING')).toBe(true);
    for (const to of CONTENT_LIFECYCLE_STAGES) {
      if (to === 'PLANNING') continue;
      expect(canTransitionContentLifecycle('IDEA', to)).toBe(false);
    }
  });

  it('rejects a multi-step skip forward (PLANNING -> READY_TO_SHOOT, skipping SCRIPTING)', () => {
    expect(canTransitionContentLifecycle('PLANNING', 'READY_TO_SHOOT')).toBe(false);
  });

  it('rejects skipping straight from PLANNING to PUBLISHED', () => {
    expect(canTransitionContentLifecycle('PLANNING', 'PUBLISHED')).toBe(false);
  });
});

describe('transitionContentLifecycle: forward path walk', () => {
  it('walks the entire forward path from IDEA to REVIEWED, one legal edge at a time', () => {
    let plan = planAtStage('IDEA');
    const forwardPath: readonly ContentLifecycleStage[] = [
      'PLANNING',
      'SCRIPTING',
      'READY_TO_SHOOT',
      'SHOOTING',
      'READY_TO_EDIT',
      'EDITING',
      'READY_TO_PUBLISH',
      'PUBLISHED',
      'REVIEWED',
    ];
    for (const next of forwardPath) {
      const result = transitionContentLifecycle(plan, next, FULLY_UNLOCKED_CONTEXT);
      expect(result.ok).toBe(true);
      if (result.ok) plan = result.value;
    }
    expect(plan.lifecycleStage).toBe('REVIEWED');
  });
});

describe('transitionContentLifecycle: rollback edges', () => {
  it('SCRIPTING -> PLANNING is a legal rollback', () => {
    const plan = planAtStage('SCRIPTING');
    const result = transitionContentLifecycle(plan, 'PLANNING');
    expect(result.ok).toBe(true);
  });

  it('EDITING -> SHOOTING is a legal rollback (skipping READY_TO_EDIT backward)', () => {
    const plan = planAtStage('EDITING');
    const result = transitionContentLifecycle(plan, 'SHOOTING');
    expect(result.ok).toBe(true);
  });

  it('READY_TO_PUBLISH -> PLANNING is a legal rollback all the way back', () => {
    const plan = planAtStage('READY_TO_PUBLISH');
    const result = transitionContentLifecycle(plan, 'PLANNING');
    expect(result.ok).toBe(true);
  });

  it('REVIEWED -> PUBLISHED rollback does not require hasCompletedReviewVersion or hasValidPublicationRecord', () => {
    const plan = planAtStage('REVIEWED');
    const result = transitionContentLifecycle(plan, 'PUBLISHED', {});
    expect(result.ok).toBe(true);
  });

  it('PUBLISHED -> READY_TO_PUBLISH rollback does not require hasValidPublicationRecord', () => {
    const plan = planAtStage('PUBLISHED');
    const result = transitionContentLifecycle(plan, 'READY_TO_PUBLISH', {});
    expect(result.ok).toBe(true);
  });

  it('REVIEWED -> EDITING rollback is legal', () => {
    const plan = planAtStage('REVIEWED');
    const result = transitionContentLifecycle(plan, 'EDITING', {});
    expect(result.ok).toBe(true);
  });
});

describe('transitionContentLifecycle: PUBLISHED precondition (hasValidPublicationRecord)', () => {
  it('rejects READY_TO_PUBLISH -> PUBLISHED without hasValidPublicationRecord', () => {
    const plan = planAtStage('READY_TO_PUBLISH');
    const result = transitionContentLifecycle(plan, 'PUBLISHED', {});
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe('PUBLISH_PRECONDITION_NOT_MET');
  });

  it('rejects READY_TO_PUBLISH -> PUBLISHED when hasValidPublicationRecord is explicitly false', () => {
    const plan = planAtStage('READY_TO_PUBLISH');
    const result = transitionContentLifecycle(plan, 'PUBLISHED', {
      hasValidPublicationRecord: false,
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe('PUBLISH_PRECONDITION_NOT_MET');
  });

  it('allows READY_TO_PUBLISH -> PUBLISHED when hasValidPublicationRecord is true', () => {
    const plan = planAtStage('READY_TO_PUBLISH');
    const result = transitionContentLifecycle(plan, 'PUBLISHED', {
      hasValidPublicationRecord: true,
    });
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.value.lifecycleStage).toBe('PUBLISHED');
  });
});

describe('transitionContentLifecycle: REVIEWED precondition (hasCompletedReviewVersion)', () => {
  it('rejects PUBLISHED -> REVIEWED without hasCompletedReviewVersion', () => {
    const plan = planAtStage('PUBLISHED');
    const result = transitionContentLifecycle(plan, 'REVIEWED', {});
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe('REVIEW_PRECONDITION_NOT_MET');
  });

  it('rejects PUBLISHED -> REVIEWED when hasCompletedReviewVersion is explicitly false', () => {
    const plan = planAtStage('PUBLISHED');
    const result = transitionContentLifecycle(plan, 'REVIEWED', {
      hasCompletedReviewVersion: false,
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe('REVIEW_PRECONDITION_NOT_MET');
  });

  it('allows PUBLISHED -> REVIEWED when hasCompletedReviewVersion is true', () => {
    const plan = planAtStage('PUBLISHED');
    const result = transitionContentLifecycle(plan, 'REVIEWED', {
      hasCompletedReviewVersion: true,
    });
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.value.lifecycleStage).toBe('REVIEWED');
  });

  it('a PUBLISH precondition failure does not also require the REVIEW precondition (edge-scoped, not stage-generic)', () => {
    const plan = planAtStage('READY_TO_PUBLISH');
    const result = transitionContentLifecycle(plan, 'PUBLISHED', {
      hasCompletedReviewVersion: true,
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe('PUBLISH_PRECONDITION_NOT_MET');
  });
});

describe('transitionContentLifecycle: invalid graph edges', () => {
  it('rejects an invalid forward skip with INVALID_LIFECYCLE_TRANSITION', () => {
    const plan = planAtStage('PLANNING');
    const result = transitionContentLifecycle(plan, 'READY_TO_SHOOT');
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe('INVALID_LIFECYCLE_TRANSITION');
  });

  it('rejects a same-stage transition with INVALID_LIFECYCLE_TRANSITION', () => {
    const plan = planAtStage('SCRIPTING');
    const result = transitionContentLifecycle(plan, 'SCRIPTING');
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe('INVALID_LIFECYCLE_TRANSITION');
  });

  it('rejects transitioning back to IDEA from any stage', () => {
    const plan = planAtStage('PLANNING');
    const result = transitionContentLifecycle(plan, 'IDEA');
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe('INVALID_LIFECYCLE_TRANSITION');
  });
});

describe('transitionContentLifecycle: guard precedence', () => {
  it('a deleted plan is rejected with DELETED_ENTITY_MUTATION even for an otherwise-legal edge', () => {
    const plan = planAtStage('PLANNING', { deletedAt: '2026-01-02T00:00:00.000Z' });
    const result = transitionContentLifecycle(plan, 'SCRIPTING');
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe('DELETED_ENTITY_MUTATION');
  });

  it('deleted guard wins over recordStatus guard when both would fail', () => {
    const plan = planAtStage('PLANNING', {
      recordStatus: 'CANCELLED',
      deletedAt: '2026-01-02T00:00:00.000Z',
    });
    const result = transitionContentLifecycle(plan, 'SCRIPTING');
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe('DELETED_ENTITY_MUTATION');
  });

  it('deleted guard wins even when the target edge is also graph-invalid', () => {
    const plan = planAtStage('PLANNING', { deletedAt: '2026-01-02T00:00:00.000Z' });
    const result = transitionContentLifecycle(plan, 'PUBLISHED');
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe('DELETED_ENTITY_MUTATION');
  });

  it.each<ContentRecordStatus>(['PAUSED', 'CANCELLED', 'ARCHIVED'])(
    'recordStatus %s blocks an otherwise-legal transition with RECORD_STATUS_BLOCKS_TRANSITION',
    (recordStatus) => {
      const plan = planAtStage('PLANNING', {
        recordStatus,
        archivedAt: recordStatus === 'ARCHIVED' ? '2026-01-02T00:00:00.000Z' : null,
      });
      const result = transitionContentLifecycle(plan, 'SCRIPTING');
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.error.code).toBe('RECORD_STATUS_BLOCKS_TRANSITION');
    },
  );

  it('recordStatus guard wins over an invalid-graph edge when both would fail', () => {
    const plan = planAtStage('PLANNING', { recordStatus: 'PAUSED' });
    const result = transitionContentLifecycle(plan, 'PUBLISHED');
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe('RECORD_STATUS_BLOCKS_TRANSITION');
  });

  it('recordStatus guard wins over a precondition failure when both would fail', () => {
    const plan = planAtStage('READY_TO_PUBLISH', { recordStatus: 'PAUSED' });
    const result = transitionContentLifecycle(plan, 'PUBLISHED', {});
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe('RECORD_STATUS_BLOCKS_TRANSITION');
  });

  it('an ACTIVE, non-deleted plan on a legal edge succeeds (control case for the guard-precedence tests)', () => {
    const plan = planAtStage('PLANNING');
    const result = transitionContentLifecycle(plan, 'SCRIPTING');
    expect(result.ok).toBe(true);
  });

  it('the defensive UNKNOWN_LIFECYCLE guard rejects a stage value outside the known enum', () => {
    const plan = planAtStage('PLANNING');
    const bogus = 'BOGUS_STAGE' as unknown as ContentLifecycleStage;
    const result = transitionContentLifecycle(plan, bogus);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe('UNKNOWN_LIFECYCLE');
  });
});

describe('transitionContentLifecycle: recordStatus interaction (pause/cancel/archive/restore never touch lifecycleStage)', () => {
  it('pausing a plan mid-lifecycle preserves lifecycleStage', () => {
    const plan = planAtStage('SHOOTING');
    const paused = pauseContentPlan(plan);
    expect(paused.lifecycleStage).toBe('SHOOTING');
    expect(paused.recordStatus).toBe('PAUSED');
  });

  it('resuming a paused plan preserves lifecycleStage', () => {
    const plan = planAtStage('SHOOTING');
    const resumed = resumeContentPlan(pauseContentPlan(plan));
    expect(resumed.lifecycleStage).toBe('SHOOTING');
    expect(resumed.recordStatus).toBe('ACTIVE');
  });

  it('cancelling a plan mid-lifecycle preserves lifecycleStage', () => {
    const plan = planAtStage('EDITING');
    const cancelled = cancelContentPlan(plan);
    expect(cancelled.lifecycleStage).toBe('EDITING');
    expect(cancelled.recordStatus).toBe('CANCELLED');
  });

  it('archiving a plan mid-lifecycle preserves lifecycleStage', () => {
    const plan = planAtStage('READY_TO_PUBLISH');
    const archived = archiveContentPlan(plan);
    expect(archived.lifecycleStage).toBe('READY_TO_PUBLISH');
    expect(archived.recordStatus).toBe('ARCHIVED');
  });

  it('restoring an archived plan preserves lifecycleStage (restore only ever affects recordStatus)', () => {
    const plan = planAtStage('PUBLISHED');
    const restored = restoreContentPlan(archiveContentPlan(plan));
    expect(restored.lifecycleStage).toBe('PUBLISHED');
    expect(restored.recordStatus).toBe('ACTIVE');
  });

  it('a paused plan blocks transitionContentLifecycle until resumed, then the same edge succeeds', () => {
    const plan = planAtStage('EDITING');
    const paused = pauseContentPlan(plan);
    const blocked = transitionContentLifecycle(paused, 'READY_TO_PUBLISH');
    expect(blocked.ok).toBe(false);
    if (!blocked.ok) expect(blocked.error.code).toBe('RECORD_STATUS_BLOCKS_TRANSITION');

    const resumed = resumeContentPlan(paused);
    const unblocked = transitionContentLifecycle(resumed, 'READY_TO_PUBLISH');
    expect(unblocked.ok).toBe(true);
  });
});

describe('transitionContentLifecycle: result shape, immutability, and timestamps', () => {
  it('a successful transition returns Result.ok with the new lifecycleStage', () => {
    const plan = planAtStage('PLANNING');
    const result = transitionContentLifecycle(plan, 'SCRIPTING');
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.value.lifecycleStage).toBe('SCRIPTING');
  });

  it('a rejected transition returns Result.err with a ContentLifecycleTransitionError instance', () => {
    const plan = planAtStage('PLANNING');
    const result = transitionContentLifecycle(plan, 'PUBLISHED');
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toBeInstanceOf(ContentLifecycleTransitionError);
  });

  it('the error carries the correct from/to for a rejected transition', () => {
    const plan = planAtStage('PLANNING');
    const result = transitionContentLifecycle(plan, 'PUBLISHED');
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.from).toBe('PLANNING');
      expect(result.error.to).toBe('PUBLISHED');
    }
  });

  it('the original plan is unchanged after a successful transition (new object returned)', () => {
    const plan = planAtStage('PLANNING');
    const result = transitionContentLifecycle(plan, 'SCRIPTING');
    expect(plan.lifecycleStage).toBe('PLANNING');
    if (result.ok) expect(result.value).not.toBe(plan);
  });

  it('updatedAt is set from the injected clock on a successful transition', () => {
    const plan = planAtStage('PLANNING');
    const result = transitionContentLifecycle(
      plan,
      'SCRIPTING',
      {},
      {
        clock: fakeClock('2026-05-05T00:00:00.000Z'),
      },
    );
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.value.updatedAt).toBe('2026-05-05T00:00:00.000Z');
  });

  it('createdAt is never changed by a transition', () => {
    const plan = planAtStage('PLANNING');
    const result = transitionContentLifecycle(plan, 'SCRIPTING');
    if (result.ok) expect(result.value.createdAt).toBe(plan.createdAt);
  });

  it('all other fields (title, contentType, ownership, references) are preserved across a transition', () => {
    const plan = planAtStage('PLANNING', { title: 'Preserved title', contentType: 'LIVE' });
    const result = transitionContentLifecycle(plan, 'SCRIPTING');
    if (result.ok) {
      expect(result.value.title).toBe('Preserved title');
      expect(result.value.contentType).toBe('LIVE');
      expect(result.value.creatorProfileId).toBe(plan.creatorProfileId);
      expect(result.value.creatorAccountId).toBe(plan.creatorAccountId);
    }
  });

  it('the returned plan is frozen — mutating it directly throws', () => {
    const plan = planAtStage('PLANNING');
    const result = transitionContentLifecycle(plan, 'SCRIPTING');
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(() => {
        // @ts-expect-error deliberately violating readonly to prove runtime immutability
        result.value.lifecycleStage = 'READY_TO_SHOOT';
      }).toThrow();
    }
  });

  it('a rejected transition leaves the original plan object untouched', () => {
    const plan = planAtStage('PLANNING');
    transitionContentLifecycle(plan, 'PUBLISHED');
    expect(plan.lifecycleStage).toBe('PLANNING');
  });
});

describe('mutations.ts never exposes a direct lifecycleStage setter', () => {
  it('no exported mutation function name references "lifecycle"', async () => {
    const mutationsModule = await import('@/domain/content/mutations');
    const exportedNames = Object.keys(mutationsModule);
    expect(exportedNames.some((name) => /lifecycle/i.test(name))).toBe(false);
  });
});
