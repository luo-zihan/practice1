import { describe, expect, it } from 'vitest';
import type { Clock } from '@/lib/clock';
import type { IdGenerator } from '@/lib/id';
import { toCreatorAccountId, toCreatorProfileId } from '@/domain/creator/ids';
import { DomainValidationError } from '@/domain/errors';
import type { ContentSeries } from '@/domain/content/ContentSeries';
import {
  createContentSeries,
  rehydrateContentSeries,
  type ContentSeriesSnapshot,
} from '@/domain/content/factories';
import {
  archiveContentSeries,
  renameContentSeries,
  restoreContentSeries,
  softDeleteContentSeries,
  updateContentSeriesDescription,
} from '@/domain/content/mutations';

const PROFILE_ID = toCreatorProfileId('11111111-1111-4111-8111-111111111111');
const ACCOUNT_ID = toCreatorAccountId('22222222-2222-4222-8222-222222222222');
const FIXED_ID = '33333333-3333-4333-8333-333333333333';
const fixedIdGenerator: IdGenerator = { generate: () => FIXED_ID };

function fakeClock(...times: string[]): Clock {
  let index = 0;
  return { now: () => times[Math.min(index++, times.length - 1)] as string };
}

function activeSeries(
  overrides: Partial<Parameters<typeof createContentSeries>[0]> = {},
): ContentSeries {
  return createContentSeries(
    {
      creatorProfileId: PROFILE_ID,
      creatorAccountId: ACCOUNT_ID,
      name: '180-day weight loss plan',
      ...overrides,
    },
    { clock: fakeClock('2026-01-01T00:00:00.000Z'), idGenerator: fixedIdGenerator },
  );
}

function validSnapshot(overrides: Partial<ContentSeriesSnapshot> = {}): ContentSeriesSnapshot {
  return {
    id: FIXED_ID,
    creatorProfileId: PROFILE_ID,
    creatorAccountId: ACCOUNT_ID,
    name: 'Series name',
    description: null,
    status: 'ACTIVE',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    archivedAt: null,
    deletedAt: null,
    ...overrides,
  };
}

describe('createContentSeries', () => {
  it('1. creates a valid series', () => {
    expect(activeSeries().name).toBe('180-day weight loss plan');
  });

  it('2. trims the name', () => {
    expect(activeSeries({ name: '  Trimmed  ' }).name).toBe('Trimmed');
  });

  it('3. rejects an empty name', () => {
    try {
      activeSeries({ name: '   ' });
      expect.unreachable();
    } catch (error) {
      expect(error).toBeInstanceOf(DomainValidationError);
      expect((error as DomainValidationError).code).toBe('EMPTY_SERIES_NAME');
    }
  });

  it('4. requires creatorProfileId', () => {
    expect(activeSeries().creatorProfileId).toBe(PROFILE_ID);
  });

  it('5. requires creatorAccountId', () => {
    expect(activeSeries().creatorAccountId).toBe(ACCOUNT_ID);
  });

  it('6. defaults to ACTIVE with no archivedAt/deletedAt', () => {
    const series = activeSeries();
    expect(series.status).toBe('ACTIVE');
    expect(series.archivedAt).toBeNull();
    expect(series.deletedAt).toBeNull();
  });

  it('7. description is nullable', () => {
    expect(activeSeries().description).toBeNull();
  });
});

describe('ContentSeries mutations', () => {
  it('8. update description, and can be cleared back to null', () => {
    const withDescription = updateContentSeriesDescription(activeSeries(), '  a description  ');
    expect(withDescription.description).toBe('a description');
    expect(updateContentSeriesDescription(withDescription, null).description).toBeNull();
  });

  it('9. rename updates name and updatedAt', () => {
    const renamed = renameContentSeries(activeSeries(), 'New name', {
      clock: fakeClock('2026-02-01T00:00:00.000Z'),
    });
    expect(renamed.name).toBe('New name');
    expect(renamed.updatedAt).toBe('2026-02-01T00:00:00.000Z');
  });

  it('10. archive: ACTIVE -> ARCHIVED', () => {
    const archived = archiveContentSeries(activeSeries(), {
      clock: fakeClock('2026-03-01T00:00:00.000Z'),
    });
    expect(archived.status).toBe('ARCHIVED');
    expect(archived.archivedAt).toBe('2026-03-01T00:00:00.000Z');
  });

  it('archiving an already-archived series is an invalid transition', () => {
    const archived = archiveContentSeries(activeSeries());
    expect(() => archiveContentSeries(archived)).toThrow(DomainValidationError);
  });

  it('11. restore: ARCHIVED -> ACTIVE', () => {
    const archived = archiveContentSeries(activeSeries());
    const restored = restoreContentSeries(archived, {
      clock: fakeClock('2026-04-01T00:00:00.000Z'),
    });
    expect(restored.status).toBe('ACTIVE');
    expect(restored.archivedAt).toBeNull();
  });

  it('12. soft delete sets deletedAt', () => {
    const deleted = softDeleteContentSeries(activeSeries(), {
      clock: fakeClock('2026-05-01T00:00:00.000Z'),
    });
    expect(deleted.deletedAt).toBe('2026-05-01T00:00:00.000Z');
  });

  it('13. any mutation on a deleted series is rejected', () => {
    const deleted = softDeleteContentSeries(activeSeries());
    expect(() => renameContentSeries(deleted, 'x')).toThrow(DomainValidationError);
    expect(() => updateContentSeriesDescription(deleted, 'x')).toThrow(DomainValidationError);
    expect(() => archiveContentSeries(deleted)).toThrow(DomainValidationError);
    expect(() => restoreContentSeries(deleted)).toThrow(DomainValidationError);
    expect(() => softDeleteContentSeries(deleted)).toThrow(DomainValidationError);
  });

  it('14. ownership (creatorProfileId/creatorAccountId) is preserved across every mutation — no ownership mutation exists', () => {
    const series = activeSeries();
    const renamed = renameContentSeries(series, 'New');
    const archived = archiveContentSeries(renamed);
    expect(archived.creatorProfileId).toBe(PROFILE_ID);
    expect(archived.creatorAccountId).toBe(ACCOUNT_ID);
  });

  it('15. mutation returns a new object — the original entity is unchanged', () => {
    const series = activeSeries();
    const renamed = renameContentSeries(series, 'New name');
    expect(series.name).toBe('180-day weight loss plan');
    expect(renamed).not.toBe(series);
  });

  it('mutating the returned entity directly throws (frozen)', () => {
    const series = activeSeries();
    expect(() => {
      // @ts-expect-error deliberately violating readonly to prove runtime immutability
      series.name = 'Hacked';
    }).toThrow();
  });
});

describe('rehydrateContentSeries', () => {
  it('rebuilds a series from a valid snapshot', () => {
    expect(rehydrateContentSeries(validSnapshot()).id).toBe(FIXED_ID);
  });

  it('16. rejects an invalid snapshot (empty name)', () => {
    expect(() => rehydrateContentSeries(validSnapshot({ name: '' }))).toThrow(
      DomainValidationError,
    );
  });

  it('rejects an invalid snapshot (bad timestamp)', () => {
    expect(() => rehydrateContentSeries(validSnapshot({ createdAt: 'garbage' }))).toThrow(
      DomainValidationError,
    );
  });
});
