import { describe, expect, it } from 'vitest';
import type { Clock } from '@/lib/clock';
import type { IdGenerator } from '@/lib/id';
import { createCreatorAccount, createCreatorProfile } from '@/domain/creator/factories';
import { toCreatorProfileId } from '@/domain/creator/ids';
import {
  fromCreatorAccountRow,
  fromCreatorProfileRow,
  toCreatorAccountRow,
  toCreatorProfileRow,
  type CreatorAccountRow,
  type CreatorProfileRow,
} from '@/database/mappers/creatorMapper';
import { PersistenceMappingError } from '@/database/mappers/errors';

const FIXED_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const fixedIdGenerator: IdGenerator = { generate: () => FIXED_ID };
function fakeClock(time: string): Clock {
  return { now: () => time };
}

const PROFILE_ID = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

function baseProfileRow(overrides: Partial<CreatorProfileRow> = {}): CreatorProfileRow {
  return {
    id: PROFILE_ID,
    displayName: 'Test Creator',
    status: 'ACTIVE',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    archivedAt: null,
    deletedAt: null,
    ...overrides,
  };
}

function baseAccountRow(overrides: Partial<CreatorAccountRow> = {}): CreatorAccountRow {
  return {
    id: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
    creatorProfileId: PROFILE_ID,
    name: 'Main Account',
    platformKind: 'TIKTOK',
    platformAccountId: null,
    handle: null,
    status: 'ACTIVE',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    archivedAt: null,
    deletedAt: null,
    ...overrides,
  };
}

describe('creatorMapper: CreatorProfile', () => {
  it('toCreatorProfileRow copies every field 1:1', () => {
    const entity = createCreatorProfile(
      { displayName: 'Ada' },
      { clock: fakeClock('2026-02-01T00:00:00.000Z'), idGenerator: fixedIdGenerator },
    );
    expect(toCreatorProfileRow(entity)).toEqual({
      id: FIXED_ID,
      displayName: 'Ada',
      status: 'ACTIVE',
      createdAt: '2026-02-01T00:00:00.000Z',
      updatedAt: '2026-02-01T00:00:00.000Z',
      archivedAt: null,
      deletedAt: null,
    });
  });

  it('fromCreatorProfileRow rebuilds a valid entity from a row', () => {
    const entity = fromCreatorProfileRow(baseProfileRow());
    expect(entity.id).toBe(PROFILE_ID);
    expect(entity.displayName).toBe('Test Creator');
    expect(entity.status).toBe('ACTIVE');
  });

  it('round-trips: entity -> row -> entity yields an equivalent entity', () => {
    const entity = createCreatorProfile(
      { displayName: 'Round Trip' },
      { clock: fakeClock('2026-03-01T00:00:00.000Z'), idGenerator: fixedIdGenerator },
    );
    const rebuilt = fromCreatorProfileRow(toCreatorProfileRow(entity) as CreatorProfileRow);
    expect(rebuilt).toEqual(entity);
  });

  it('round-trips an archived profile (archivedAt non-null)', () => {
    const row = baseProfileRow({ status: 'ARCHIVED', archivedAt: '2026-04-01T00:00:00.000Z' });
    const entity = fromCreatorProfileRow(row);
    expect(entity.status).toBe('ARCHIVED');
    expect(entity.archivedAt).toBe('2026-04-01T00:00:00.000Z');
  });

  it('round-trips a soft-deleted profile (deletedAt non-null, status independent)', () => {
    const row = baseProfileRow({ deletedAt: '2026-05-01T00:00:00.000Z' });
    const entity = fromCreatorProfileRow(row);
    expect(entity.deletedAt).toBe('2026-05-01T00:00:00.000Z');
    expect(entity.status).toBe('ACTIVE');
  });

  it('rejects an unrecognized status with PersistenceMappingError', () => {
    const row = baseProfileRow({ status: 'DELETED' as CreatorProfileRow['status'] });
    expect(() => fromCreatorProfileRow(row)).toThrow(PersistenceMappingError);
  });

  it('rejects an inconsistent status/archivedAt combination (ARCHIVED with null archivedAt)', () => {
    const row = baseProfileRow({ status: 'ARCHIVED', archivedAt: null });
    expect(() => fromCreatorProfileRow(row)).toThrow(PersistenceMappingError);
  });

  it('rejects a malformed timestamp', () => {
    const row = baseProfileRow({ createdAt: 'not-a-date' });
    expect(() => fromCreatorProfileRow(row)).toThrow(PersistenceMappingError);
  });

  it('rejects an empty displayName', () => {
    const row = baseProfileRow({ displayName: '' });
    expect(() => fromCreatorProfileRow(row)).toThrow(PersistenceMappingError);
  });

  it('the wrapped PersistenceMappingError carries the table name and a cause', () => {
    const row = baseProfileRow({ displayName: '' });
    try {
      fromCreatorProfileRow(row);
      expect.unreachable();
    } catch (error) {
      expect(error).toBeInstanceOf(PersistenceMappingError);
      expect((error as PersistenceMappingError).table).toBe('creator_profiles');
      expect((error as PersistenceMappingError).cause).toBeDefined();
    }
  });
});

describe('creatorMapper: CreatorAccount', () => {
  it('toCreatorAccountRow copies every field 1:1, including nullable platformAccountId/handle', () => {
    const entity = createCreatorAccount(
      {
        creatorProfileId: toCreatorProfileId(PROFILE_ID),
        name: 'Handle Test',
        platformKind: 'YOUTUBE',
        platformAccountId: 'yt-123',
        handle: '@handle',
      },
      { clock: fakeClock('2026-02-01T00:00:00.000Z'), idGenerator: fixedIdGenerator },
    );
    const row = toCreatorAccountRow(entity);
    expect(row.platformAccountId).toBe('yt-123');
    expect(row.handle).toBe('@handle');
    expect(row.platformKind).toBe('YOUTUBE');
  });

  it('fromCreatorAccountRow rebuilds a valid entity with nullable fields as null', () => {
    const entity = fromCreatorAccountRow(baseAccountRow());
    expect(entity.platformAccountId).toBeNull();
    expect(entity.handle).toBeNull();
    expect(entity.platformKind).toBe('TIKTOK');
  });

  it('round-trips: entity -> row -> entity yields an equivalent entity', () => {
    const entity = createCreatorAccount(
      { creatorProfileId: toCreatorProfileId(PROFILE_ID), name: 'RT', platformKind: 'INSTAGRAM' },
      { clock: fakeClock('2026-03-01T00:00:00.000Z'), idGenerator: fixedIdGenerator },
    );
    const rebuilt = fromCreatorAccountRow(toCreatorAccountRow(entity) as CreatorAccountRow);
    expect(rebuilt).toEqual(entity);
  });

  it('round-trips a PAUSED account', () => {
    const row = baseAccountRow({ status: 'PAUSED' });
    expect(fromCreatorAccountRow(row).status).toBe('PAUSED');
  });

  it('round-trips an archived account (archivedAt non-null)', () => {
    const row = baseAccountRow({ status: 'ARCHIVED', archivedAt: '2026-04-01T00:00:00.000Z' });
    const entity = fromCreatorAccountRow(row);
    expect(entity.status).toBe('ARCHIVED');
    expect(entity.archivedAt).toBe('2026-04-01T00:00:00.000Z');
  });

  it('round-trips a soft-deleted account', () => {
    const row = baseAccountRow({ deletedAt: '2026-05-01T00:00:00.000Z' });
    expect(fromCreatorAccountRow(row).deletedAt).toBe('2026-05-01T00:00:00.000Z');
  });

  it('rejects an unrecognized platformKind', () => {
    const row = baseAccountRow({ platformKind: 'FACEBOOK' });
    expect(() => fromCreatorAccountRow(row)).toThrow(PersistenceMappingError);
  });

  it('rejects an unrecognized status', () => {
    const row = baseAccountRow({ status: 'DELETED' as CreatorAccountRow['status'] });
    expect(() => fromCreatorAccountRow(row)).toThrow(PersistenceMappingError);
  });

  it('rejects an inconsistent status/archivedAt combination', () => {
    const row = baseAccountRow({ status: 'ACTIVE', archivedAt: '2026-01-01T00:00:00.000Z' });
    expect(() => fromCreatorAccountRow(row)).toThrow(PersistenceMappingError);
  });

  it('rejects an empty name', () => {
    const row = baseAccountRow({ name: '   ' });
    expect(() => fromCreatorAccountRow(row)).toThrow(PersistenceMappingError);
  });
});
