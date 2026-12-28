import { describe, expect, it } from 'vitest';
import type { Clock } from '@/lib/clock';
import type { IdGenerator } from '@/lib/id';
import type { CreatorProfile } from '@/domain/creator/CreatorProfile';
import { DomainValidationError } from '@/domain/errors';
import {
  createCreatorProfile,
  rehydrateCreatorProfile,
  type CreatorProfileSnapshot,
} from '@/domain/creator/factories';
import {
  archiveCreatorProfile,
  renameCreatorProfile,
  restoreCreatorProfile,
  softDeleteCreatorProfile,
} from '@/domain/creator/mutations';

const FIXED_ID = '11111111-1111-4111-8111-111111111111';
const fixedIdGenerator: IdGenerator = { generate: () => FIXED_ID };

function fakeClock(...times: string[]): Clock {
  let index = 0;
  return { now: () => times[Math.min(index++, times.length - 1)] as string };
}

function validSnapshot(overrides: Partial<CreatorProfileSnapshot> = {}): CreatorProfileSnapshot {
  return {
    id: FIXED_ID,
    displayName: 'Ada',
    status: 'ACTIVE',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    archivedAt: null,
    deletedAt: null,
    ...overrides,
  };
}

describe('createCreatorProfile', () => {
  it('1. creates a valid profile', () => {
    const profile = createCreatorProfile({ displayName: 'Ada Lovelace' });
    expect(profile.displayName).toBe('Ada Lovelace');
  });

  it('2. trims the display name', () => {
    const profile = createCreatorProfile({ displayName: '  Ada  ' });
    expect(profile.displayName).toBe('Ada');
  });

  it('3. rejects an empty (whitespace-only) display name', () => {
    expect(() => createCreatorProfile({ displayName: '   ' })).toThrow(DomainValidationError);
    try {
      createCreatorProfile({ displayName: '' });
    } catch (error) {
      expect(error).toBeInstanceOf(DomainValidationError);
      expect((error as DomainValidationError).code).toBe('EMPTY_DISPLAY_NAME');
    }
  });

  it('4. generates an id via the injected IdGenerator', () => {
    const profile = createCreatorProfile({ displayName: 'Ada' }, { idGenerator: fixedIdGenerator });
    expect(profile.id).toBe(FIXED_ID);
  });

  it('5. defaults to ACTIVE with no archivedAt/deletedAt', () => {
    const profile = createCreatorProfile({ displayName: 'Ada' });
    expect(profile.status).toBe('ACTIVE');
    expect(profile.archivedAt).toBeNull();
    expect(profile.deletedAt).toBeNull();
  });

  it('33. createdAt and updatedAt come from the injected clock and are equal on creation', () => {
    const clock = fakeClock('2026-01-01T00:00:00.000Z');
    const profile = createCreatorProfile({ displayName: 'Ada' }, { clock });
    expect(profile.createdAt).toBe('2026-01-01T00:00:00.000Z');
    expect(profile.updatedAt).toBe('2026-01-01T00:00:00.000Z');
  });
});

describe('CreatorProfile lifecycle mutations', () => {
  function activeProfile(): CreatorProfile {
    return createCreatorProfile(
      { displayName: 'Ada' },
      { clock: fakeClock('2026-01-01T00:00:00.000Z'), idGenerator: fixedIdGenerator },
    );
  }

  it('6. archive: ACTIVE -> ARCHIVED sets archivedAt and updatedAt', () => {
    const profile = activeProfile();
    const archived = archiveCreatorProfile(profile, {
      clock: fakeClock('2026-02-01T00:00:00.000Z'),
    });
    expect(archived.status).toBe('ARCHIVED');
    expect(archived.archivedAt).toBe('2026-02-01T00:00:00.000Z');
    expect(archived.updatedAt).toBe('2026-02-01T00:00:00.000Z');
  });

  it('archiving an already-archived profile is an invalid transition', () => {
    const archived = archiveCreatorProfile(activeProfile());
    expect(() => archiveCreatorProfile(archived)).toThrow(DomainValidationError);
  });

  it('7. restore: ARCHIVED -> ACTIVE clears archivedAt', () => {
    const archived = archiveCreatorProfile(activeProfile());
    const restored = restoreCreatorProfile(archived, {
      clock: fakeClock('2026-03-01T00:00:00.000Z'),
    });
    expect(restored.status).toBe('ACTIVE');
    expect(restored.archivedAt).toBeNull();
    expect(restored.updatedAt).toBe('2026-03-01T00:00:00.000Z');
  });

  it('restoring a non-archived (ACTIVE) profile is an invalid transition', () => {
    expect(() => restoreCreatorProfile(activeProfile())).toThrow(DomainValidationError);
  });

  it('8. soft delete sets deletedAt without clearing status', () => {
    const profile = activeProfile();
    const deleted = softDeleteCreatorProfile(profile, {
      clock: fakeClock('2026-04-01T00:00:00.000Z'),
    });
    expect(deleted.deletedAt).toBe('2026-04-01T00:00:00.000Z');
    expect(deleted.status).toBe('ACTIVE');
  });

  it('9. any mutation on a deleted profile is rejected', () => {
    const deleted = softDeleteCreatorProfile(activeProfile());
    expect(() => renameCreatorProfile(deleted, 'New Name')).toThrow(DomainValidationError);
    expect(() => archiveCreatorProfile(deleted)).toThrow(DomainValidationError);
    expect(() => restoreCreatorProfile(deleted)).toThrow(DomainValidationError);
    expect(() => softDeleteCreatorProfile(deleted)).toThrow(DomainValidationError);
    try {
      renameCreatorProfile(deleted, 'New Name');
    } catch (error) {
      expect((error as DomainValidationError).code).toBe('DELETED_ENTITY_MUTATION');
    }
  });

  it('10. rename updates displayName and updatedAt', () => {
    const profile = activeProfile();
    const renamed = renameCreatorProfile(profile, 'Ada Byron', {
      clock: fakeClock('2026-05-01T00:00:00.000Z'),
    });
    expect(renamed.displayName).toBe('Ada Byron');
    expect(renamed.updatedAt).toBe('2026-05-01T00:00:00.000Z');
  });

  it('11. mutation returns a new object — the original entity is unchanged', () => {
    const profile = activeProfile();
    const renamed = renameCreatorProfile(profile, 'Ada Byron');
    expect(profile.displayName).toBe('Ada');
    expect(renamed).not.toBe(profile);
  });

  it('mutating the returned entity directly throws (frozen)', () => {
    const profile = activeProfile();
    expect(() => {
      // @ts-expect-error deliberately violating readonly to prove runtime immutability
      profile.displayName = 'Hacked';
    }).toThrow();
  });
});

describe('rehydrateCreatorProfile', () => {
  it('rebuilds a profile from a valid snapshot without minting a new id/timestamps', () => {
    const snapshot = validSnapshot();
    const profile = rehydrateCreatorProfile(snapshot);
    expect(profile.id).toBe(FIXED_ID);
    expect(profile.createdAt).toBe(snapshot.createdAt);
  });

  it('12. rejects an invalid snapshot (bad timestamp)', () => {
    expect(() => rehydrateCreatorProfile(validSnapshot({ createdAt: 'not-a-date' }))).toThrow(
      DomainValidationError,
    );
  });

  it('rejects an invalid snapshot (empty id)', () => {
    expect(() => rehydrateCreatorProfile(validSnapshot({ id: '   ' }))).toThrow(
      DomainValidationError,
    );
  });

  it('rejects an invalid snapshot (empty display name)', () => {
    expect(() => rehydrateCreatorProfile(validSnapshot({ displayName: '' }))).toThrow(
      DomainValidationError,
    );
  });
});
