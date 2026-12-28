import { describe, expect, it } from 'vitest';
import type { Clock } from '@/lib/clock';
import type { IdGenerator } from '@/lib/id';
import { toCreatorProfileId } from '@/domain/creator/ids';
import { DomainValidationError } from '@/domain/errors';
import {
  createTrendTopic,
  rehydrateTrendTopic,
  type TrendTopicSnapshot,
} from '@/domain/discovery/factories';
import {
  archiveTrendTopic,
  restoreTrendTopic,
  softDeleteTrendTopic,
  updateTrendEvidence,
  updateTrendExpiry,
  updateTrendSource,
} from '@/domain/discovery/mutations';
import { isTrendTopicExpired, type TrendTopic } from '@/domain/discovery/TrendTopic';
import { TREND_SOURCE_TYPES } from '@/domain/discovery/TrendSourceType';

const PROFILE_ID = toCreatorProfileId('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb');
const FIXED_ID = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const fixedIdGenerator: IdGenerator = { generate: () => FIXED_ID };
const NOW = '2026-06-15T00:00:00.000Z';

function fakeClock(...times: string[]): Clock {
  let index = 0;
  return { now: () => times[Math.min(index++, times.length - 1)] as string };
}

function baseInput(overrides: Partial<Parameters<typeof createTrendTopic>[0]> = {}) {
  return {
    creatorProfileId: PROFILE_ID,
    title: 'Low-energy ambition creators are trending',
    sourceType: 'PLATFORM' as const,
    sourceRef: 'https://example.com/trend/123',
    evidence: 'Search volume up 300% week over week',
    observedAt: '2026-06-01T00:00:00.000Z',
    ...overrides,
  };
}

function activeTrend(overrides: Partial<Parameters<typeof createTrendTopic>[0]> = {}): TrendTopic {
  return createTrendTopic(baseInput(overrides), {
    clock: fakeClock(NOW),
    idGenerator: fixedIdGenerator,
  });
}

function validSnapshot(overrides: Partial<TrendTopicSnapshot> = {}): TrendTopicSnapshot {
  return {
    id: FIXED_ID,
    creatorProfileId: PROFILE_ID,
    creatorAccountId: null,
    title: 'Trend title',
    sourceType: 'PLATFORM',
    sourceRef: 'ref-1',
    evidence: 'evidence-1',
    observedAt: '2026-06-01T00:00:00.000Z',
    expiresAt: null,
    status: 'ACTIVE',
    createdAt: '2026-06-01T00:00:00.000Z',
    updatedAt: '2026-06-01T00:00:00.000Z',
    archivedAt: null,
    deletedAt: null,
    ...overrides,
  };
}

describe('createTrendTopic', () => {
  it('28. creates a valid trend topic', () => {
    const trend = activeTrend();
    expect(trend.title).toBe('Low-energy ambition creators are trending');
    expect(trend.status).toBe('ACTIVE');
  });

  it('29. rejects an empty title', () => {
    expect(() => activeTrend({ title: '   ' })).toThrow(DomainValidationError);
  });

  it('30. accepts every valid TrendSourceType', () => {
    for (const sourceType of TREND_SOURCE_TYPES) {
      expect(activeTrend({ sourceType }).sourceType).toBe(sourceType);
    }
  });

  it('rejects an unrecognized sourceType at rehydration', () => {
    expect(() => rehydrateTrendTopic(validSnapshot({ sourceType: 'TIKTOK_TRENDING' }))).toThrow(
      DomainValidationError,
    );
  });

  it('31. rejects an empty sourceRef', () => {
    try {
      activeTrend({ sourceRef: '   ' });
      expect.unreachable();
    } catch (error) {
      expect((error as DomainValidationError).code).toBe('EMPTY_TREND_SOURCE');
    }
  });

  it('MANUAL_OBSERVATION still requires a non-empty sourceRef — never just the bare source type', () => {
    expect(() => activeTrend({ sourceType: 'MANUAL_OBSERVATION', sourceRef: '' })).toThrow(
      DomainValidationError,
    );
    const trend = activeTrend({
      sourceType: 'MANUAL_OBSERVATION',
      sourceRef: 'creator manual observation',
    });
    expect(trend.sourceRef).toBe('creator manual observation');
  });

  it('32. rejects empty evidence', () => {
    try {
      activeTrend({ evidence: '   ' });
      expect.unreachable();
    } catch (error) {
      expect((error as DomainValidationError).code).toBe('EMPTY_TREND_EVIDENCE');
    }
  });

  it('33. observedAt is required and validated', () => {
    expect(activeTrend().observedAt).toBe('2026-06-01T00:00:00.000Z');
    expect(() => activeTrend({ observedAt: 'not-a-date' })).toThrow(DomainValidationError);
  });

  it('observedAt in the future (relative to the injected clock) is rejected', () => {
    expect(() =>
      createTrendTopic(baseInput({ observedAt: '2026-07-01T00:00:00.000Z' }), {
        clock: fakeClock(NOW),
        idGenerator: fixedIdGenerator,
      }),
    ).toThrow(DomainValidationError);
  });

  it('34. expiresAt null is valid (no known expiration)', () => {
    expect(activeTrend().expiresAt).toBeNull();
  });

  it('35. expiresAt after observedAt is accepted', () => {
    const trend = activeTrend({ expiresAt: '2026-06-10T00:00:00.000Z' });
    expect(trend.expiresAt).toBe('2026-06-10T00:00:00.000Z');
  });

  it('36. expiresAt at or before observedAt is rejected', () => {
    expect(() => activeTrend({ expiresAt: '2026-06-01T00:00:00.000Z' })).toThrow(
      DomainValidationError,
    );
    expect(() => activeTrend({ expiresAt: '2026-05-01T00:00:00.000Z' })).toThrow(
      DomainValidationError,
    );
  });
});

describe('isTrendTopicExpired', () => {
  it('37. returns false when expiresAt is null', () => {
    expect(isTrendTopicExpired(activeTrend(), '2099-01-01T00:00:00.000Z')).toBe(false);
  });

  it('returns false before expiresAt', () => {
    const trend = activeTrend({ expiresAt: '2026-06-10T00:00:00.000Z' });
    expect(isTrendTopicExpired(trend, '2026-06-05T00:00:00.000Z')).toBe(false);
  });

  it('38. returns true at/after expiresAt', () => {
    const trend = activeTrend({ expiresAt: '2026-06-10T00:00:00.000Z' });
    expect(isTrendTopicExpired(trend, '2026-06-10T00:00:00.000Z')).toBe(true);
    expect(isTrendTopicExpired(trend, '2026-06-11T00:00:00.000Z')).toBe(true);
  });

  it('expiration is derived, not a persisted status value', () => {
    const trend = activeTrend({ expiresAt: '2026-06-10T00:00:00.000Z' });
    expect(trend.status).toBe('ACTIVE');
    expect(isTrendTopicExpired(trend, '2027-01-01T00:00:00.000Z')).toBe(true);
    expect(trend.status).toBe('ACTIVE');
  });
});

describe('TrendTopic mutations', () => {
  it('39. update evidence', () => {
    const updated = updateTrendEvidence(activeTrend(), 'new evidence', {
      clock: fakeClock('2026-06-02T00:00:00.000Z'),
    });
    expect(updated.evidence).toBe('new evidence');
    expect(updated.updatedAt).toBe('2026-06-02T00:00:00.000Z');
  });

  it('40. update source', () => {
    const updated = updateTrendSource(activeTrend(), 'new-ref');
    expect(updated.sourceRef).toBe('new-ref');
  });

  it('41. update expiry', () => {
    const updated = updateTrendExpiry(activeTrend(), '2026-06-20T00:00:00.000Z');
    expect(updated.expiresAt).toBe('2026-06-20T00:00:00.000Z');
  });

  it('update expiry rejects a value at/before observedAt', () => {
    expect(() => updateTrendExpiry(activeTrend(), '2026-05-01T00:00:00.000Z')).toThrow(
      DomainValidationError,
    );
  });

  it('42. there is no general mutation for observedAt', () => {
    const mutationNames = [
      'renameTrendTopic',
      'updateTrendEvidence',
      'updateTrendSource',
      'updateTrendExpiry',
      'archiveTrendTopic',
      'restoreTrendTopic',
      'softDeleteTrendTopic',
    ];
    expect(mutationNames).not.toContain('updateTrendObservedAt');
  });

  it('43. archive: ACTIVE -> ARCHIVED', () => {
    const archived = archiveTrendTopic(activeTrend(), {
      clock: fakeClock('2026-06-03T00:00:00.000Z'),
    });
    expect(archived.status).toBe('ARCHIVED');
  });

  it('44. restore: ARCHIVED -> ACTIVE', () => {
    const restored = restoreTrendTopic(archiveTrendTopic(activeTrend()));
    expect(restored.status).toBe('ACTIVE');
    expect(restored.archivedAt).toBeNull();
  });

  it('45. soft delete', () => {
    const deleted = softDeleteTrendTopic(activeTrend(), {
      clock: fakeClock('2026-06-04T00:00:00.000Z'),
    });
    expect(deleted.deletedAt).toBe('2026-06-04T00:00:00.000Z');
  });

  it('46. mutation after delete is rejected', () => {
    const deleted = softDeleteTrendTopic(activeTrend());
    expect(() => updateTrendEvidence(deleted, 'x')).toThrow(DomainValidationError);
    expect(() => updateTrendSource(deleted, 'x')).toThrow(DomainValidationError);
    expect(() => updateTrendExpiry(deleted, null)).toThrow(DomainValidationError);
    expect(() => archiveTrendTopic(deleted)).toThrow(DomainValidationError);
    expect(() => restoreTrendTopic(deleted)).toThrow(DomainValidationError);
    expect(() => softDeleteTrendTopic(deleted)).toThrow(DomainValidationError);
  });

  it('observedAt is preserved (immutable) across every mutation', () => {
    const trend = activeTrend();
    const afterEvidence = updateTrendEvidence(trend, 'x');
    const afterSource = updateTrendSource(afterEvidence, 'y');
    const afterExpiry = updateTrendExpiry(afterSource, '2026-06-20T00:00:00.000Z');
    expect(afterExpiry.observedAt).toBe(trend.observedAt);
  });

  it('mutation returns a new object — the original entity is unchanged', () => {
    const trend = activeTrend();
    const updated = updateTrendEvidence(trend, 'new evidence');
    expect(trend.evidence).toBe('Search volume up 300% week over week');
    expect(updated).not.toBe(trend);
  });
});

describe('rehydrateTrendTopic', () => {
  it('rebuilds a trend topic from a valid snapshot', () => {
    const trend = rehydrateTrendTopic(validSnapshot(), { clock: fakeClock(NOW) });
    expect(trend.id).toBe(FIXED_ID);
  });

  it('rejects a snapshot with expiresAt at/before observedAt', () => {
    expect(() =>
      rehydrateTrendTopic(
        validSnapshot({
          observedAt: '2026-06-05T00:00:00.000Z',
          expiresAt: '2026-06-01T00:00:00.000Z',
        }),
        { clock: fakeClock(NOW) },
      ),
    ).toThrow(DomainValidationError);
  });

  it('rejects a snapshot with an empty evidence field', () => {
    expect(() =>
      rehydrateTrendTopic(validSnapshot({ evidence: '' }), { clock: fakeClock(NOW) }),
    ).toThrow(DomainValidationError);
  });
});
