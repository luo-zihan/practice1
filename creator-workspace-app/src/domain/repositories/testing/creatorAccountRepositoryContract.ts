import { describe, expect, it } from 'vitest';
import { createCreatorAccount } from '@/domain/creator/factories';
import { toCreatorAccountId, toCreatorProfileId } from '@/domain/creator/ids';
import type { CreatorAccountRepository } from '../CreatorAccountRepository';

const PROFILE_ID = toCreatorProfileId('11111111-1111-4111-8111-111111111111');
const OTHER_PROFILE_ID = toCreatorProfileId('22222222-2222-4222-8222-222222222222');

export function defineCreatorAccountRepositoryContract(
  label: string,
  createRepository: () => CreatorAccountRepository,
): void {
  describe(`CreatorAccountRepository contract (${label})`, () => {
    it('getById() returns null for an unknown id', () => {
      const repository = createRepository();
      expect(repository.getById(toCreatorAccountId('unknown'))).toBeNull();
    });

    it('insert() then getById() returns the same account', () => {
      const repository = createRepository();
      const account = createCreatorAccount({
        creatorProfileId: PROFILE_ID,
        name: 'Main',
        platformKind: 'TIKTOK',
      });
      repository.insert(account);
      expect(repository.getById(account.id)).toEqual(account);
    });

    it('insert() throws on a duplicate id', () => {
      const repository = createRepository();
      const account = createCreatorAccount({
        creatorProfileId: PROFILE_ID,
        name: 'Main',
        platformKind: 'TIKTOK',
      });
      repository.insert(account);
      expect(() => repository.insert(account)).toThrow();
    });

    it('update() returns true for an existing row, false for a missing one', () => {
      const repository = createRepository();
      const account = createCreatorAccount({
        creatorProfileId: PROFILE_ID,
        name: 'Main',
        platformKind: 'TIKTOK',
      });
      expect(repository.update(account)).toBe(false);
      repository.insert(account);
      expect(repository.update({ ...account, name: 'Renamed' })).toBe(true);
      expect(repository.getById(account.id)?.name).toBe('Renamed');
    });

    it('existsById() reflects insert/absence', () => {
      const repository = createRepository();
      const account = createCreatorAccount({
        creatorProfileId: PROFILE_ID,
        name: 'Main',
        platformKind: 'TIKTOK',
      });
      expect(repository.existsById(account.id)).toBe(false);
      repository.insert(account);
      expect(repository.existsById(account.id)).toBe(true);
    });

    it('listByProfile() scopes to the given profile only', () => {
      const repository = createRepository();
      const mine = createCreatorAccount({
        creatorProfileId: PROFILE_ID,
        name: 'Mine',
        platformKind: 'TIKTOK',
      });
      const other = createCreatorAccount({
        creatorProfileId: OTHER_PROFILE_ID,
        name: 'Other',
        platformKind: 'TIKTOK',
      });
      repository.insert(mine);
      repository.insert(other);
      const result = repository.listByProfile(PROFILE_ID);
      expect(result.map((a) => a.id)).toEqual([mine.id]);
    });

    it('listByProfile() defaults to excluding soft-deleted accounts', () => {
      const repository = createRepository();
      const account = createCreatorAccount({
        creatorProfileId: PROFILE_ID,
        name: 'Deleted',
        platformKind: 'TIKTOK',
      });
      repository.insert(account);
      repository.update({ ...account, deletedAt: '2026-01-01T00:00:00.000Z' });
      expect(repository.listByProfile(PROFILE_ID)).toHaveLength(0);
      expect(repository.listByProfile(PROFILE_ID, { includeDeleted: true })).toHaveLength(1);
    });

    it('listByProfile() includes ARCHIVED/PAUSED accounts by default — only deletion is default-invisible', () => {
      const repository = createRepository();
      const account = createCreatorAccount({
        creatorProfileId: PROFILE_ID,
        name: 'Paused',
        platformKind: 'TIKTOK',
      });
      repository.insert(account);
      repository.update({ ...account, status: 'PAUSED' });
      expect(repository.listByProfile(PROFILE_ID)).toHaveLength(1);
    });

    it('listByProfile() respects pagination (limit/offset)', () => {
      const repository = createRepository();
      for (let i = 0; i < 5; i += 1) {
        repository.insert(
          createCreatorAccount({
            creatorProfileId: PROFILE_ID,
            name: `Account ${i}`,
            platformKind: 'TIKTOK',
          }),
        );
      }
      expect(repository.listByProfile(PROFILE_ID, { limit: 2 })).toHaveLength(2);
      expect(repository.listByProfile(PROFILE_ID, { limit: 2, offset: 4 })).toHaveLength(1);
    });

    it('listByProfile() rejects an invalid limit', () => {
      const repository = createRepository();
      expect(() => repository.listByProfile(PROFILE_ID, { limit: 0 })).toThrow();
      expect(() => repository.listByProfile(PROFILE_ID, { limit: 1000 })).toThrow();
    });
  });
}
