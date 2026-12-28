import { describe, expect, it } from 'vitest';
import { createCreatorProfile } from '@/domain/creator/factories';
import { toCreatorProfileId } from '@/domain/creator/ids';
import type { CreatorProfileRepository } from '../CreatorProfileRepository';

/**
 * Shared behavioral contract for any `CreatorProfileRepository` implementation — the Fake here,
 * and manually the SQLite implementation on a real device (see
 * `src/database/README.md` "Testing Strategy"). See `../README.md` "Testing".
 */
export function defineCreatorProfileRepositoryContract(
  label: string,
  createRepository: () => CreatorProfileRepository,
): void {
  describe(`CreatorProfileRepository contract (${label})`, () => {
    it('getById() returns null for an unknown id', () => {
      const repository = createRepository();
      expect(repository.getById(toCreatorProfileId('unknown-id'))).toBeNull();
    });

    it('insert() then getById() returns the same profile', () => {
      const repository = createRepository();
      const profile = createCreatorProfile({ displayName: 'Ada' });
      repository.insert(profile);
      expect(repository.getById(profile.id)).toEqual(profile);
    });

    it('insert() throws on a duplicate id — never a silent overwrite', () => {
      const repository = createRepository();
      const profile = createCreatorProfile({ displayName: 'Ada' });
      repository.insert(profile);
      expect(() => repository.insert(profile)).toThrow();
    });

    it('update() returns true and persists changes for an existing row', () => {
      const repository = createRepository();
      const profile = createCreatorProfile({ displayName: 'Ada' });
      repository.insert(profile);
      const renamed = { ...profile, displayName: 'Renamed' };
      expect(repository.update(renamed)).toBe(true);
      expect(repository.getById(profile.id)?.displayName).toBe('Renamed');
    });

    it('update() returns false for a missing row and never inserts it', () => {
      const repository = createRepository();
      const profile = createCreatorProfile({ displayName: 'Ghost' });
      expect(repository.update(profile)).toBe(false);
      expect(repository.getById(profile.id)).toBeNull();
    });

    it('a soft-deleted profile is invisible to getById() by default', () => {
      const repository = createRepository();
      const profile = createCreatorProfile({ displayName: 'Ada' });
      repository.insert(profile);
      const deleted = { ...profile, deletedAt: '2026-01-01T00:00:00.000Z' };
      repository.update(deleted);
      expect(repository.getById(profile.id)).toBeNull();
    });

    it('includeDeleted: true reveals a soft-deleted profile', () => {
      const repository = createRepository();
      const profile = createCreatorProfile({ displayName: 'Ada' });
      repository.insert(profile);
      const deleted = { ...profile, deletedAt: '2026-01-01T00:00:00.000Z' };
      repository.update(deleted);
      expect(repository.getById(profile.id, { includeDeleted: true })?.deletedAt).not.toBeNull();
    });

    it('update() on a soft-deleted row returns false (deleted rows are frozen)', () => {
      const repository = createRepository();
      const profile = createCreatorProfile({ displayName: 'Ada' });
      repository.insert(profile);
      const deleted = { ...profile, deletedAt: '2026-01-01T00:00:00.000Z' };
      repository.update(deleted);
      expect(repository.update({ ...deleted, displayName: 'After delete' })).toBe(false);
    });

    it('getActive() returns only ACTIVE, non-deleted profiles', () => {
      const repository = createRepository();
      const active = createCreatorProfile({ displayName: 'Active' });
      const archived = {
        ...createCreatorProfile({ displayName: 'Archived' }),
        status: 'ARCHIVED' as const,
        archivedAt: '2026-01-01T00:00:00.000Z',
      };
      repository.insert(active);
      repository.insert(archived);
      const result = repository.getActive();
      expect(result.map((p) => p.id)).toEqual([active.id]);
    });

    it('getActive() never assumes a single-profile product — returns multiple rows', () => {
      const repository = createRepository();
      const a = createCreatorProfile({ displayName: 'A' });
      const b = createCreatorProfile({ displayName: 'B' });
      repository.insert(a);
      repository.insert(b);
      expect(repository.getActive()).toHaveLength(2);
    });
  });
}
