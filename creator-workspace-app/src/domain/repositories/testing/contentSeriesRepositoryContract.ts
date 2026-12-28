import { describe, expect, it } from 'vitest';
import { createContentSeries } from '@/domain/content/factories';
import { toContentSeriesId } from '@/domain/content/ids';
import { toCreatorAccountId, toCreatorProfileId } from '@/domain/creator/ids';
import type { ContentSeriesRepository } from '../ContentSeriesRepository';

const PROFILE_ID = toCreatorProfileId('11111111-1111-4111-8111-111111111111');
const ACCOUNT_ID = toCreatorAccountId('22222222-2222-4222-8222-222222222222');
const OTHER_ACCOUNT_ID = toCreatorAccountId('33333333-3333-4333-8333-333333333333');

export function defineContentSeriesRepositoryContract(
  label: string,
  createRepository: () => ContentSeriesRepository,
): void {
  describe(`ContentSeriesRepository contract (${label})`, () => {
    it('getById() returns null for an unknown id', () => {
      expect(createRepository().getById(toContentSeriesId('unknown'))).toBeNull();
    });

    it('insert() then getById() returns the same series', () => {
      const repository = createRepository();
      const series = createContentSeries({
        creatorProfileId: PROFILE_ID,
        creatorAccountId: ACCOUNT_ID,
        name: 'Series',
      });
      repository.insert(series);
      expect(repository.getById(series.id)).toEqual(series);
    });

    it('insert() throws on a duplicate id', () => {
      const repository = createRepository();
      const series = createContentSeries({
        creatorProfileId: PROFILE_ID,
        creatorAccountId: ACCOUNT_ID,
        name: 'Series',
      });
      repository.insert(series);
      expect(() => repository.insert(series)).toThrow();
    });

    it('update() returns true for existing, false for missing', () => {
      const repository = createRepository();
      const series = createContentSeries({
        creatorProfileId: PROFILE_ID,
        creatorAccountId: ACCOUNT_ID,
        name: 'Series',
      });
      expect(repository.update(series)).toBe(false);
      repository.insert(series);
      expect(repository.update({ ...series, name: 'Renamed' })).toBe(true);
    });

    it('a soft-deleted series is invisible by default; visible with includeDeleted', () => {
      const repository = createRepository();
      const series = createContentSeries({
        creatorProfileId: PROFILE_ID,
        creatorAccountId: ACCOUNT_ID,
        name: 'Series',
      });
      repository.insert(series);
      repository.update({ ...series, deletedAt: '2026-01-01T00:00:00.000Z' });
      expect(repository.getById(series.id)).toBeNull();
      expect(repository.getById(series.id, { includeDeleted: true })).not.toBeNull();
    });

    it('listByAccount() scopes to the given account and filters by status', () => {
      const repository = createRepository();
      const mine = createContentSeries({
        creatorProfileId: PROFILE_ID,
        creatorAccountId: ACCOUNT_ID,
        name: 'Mine',
      });
      const other = createContentSeries({
        creatorProfileId: PROFILE_ID,
        creatorAccountId: OTHER_ACCOUNT_ID,
        name: 'Other',
      });
      repository.insert(mine);
      repository.insert(other);
      expect(repository.listByAccount(ACCOUNT_ID).map((s) => s.id)).toEqual([mine.id]);
      expect(repository.listByAccount(ACCOUNT_ID, { status: 'ARCHIVED' })).toHaveLength(0);
    });

    it('never returns ContentPlan children — only ContentSeries fields', () => {
      const repository = createRepository();
      const series = createContentSeries({
        creatorProfileId: PROFILE_ID,
        creatorAccountId: ACCOUNT_ID,
        name: 'Series',
      });
      repository.insert(series);
      const result = repository.getById(series.id);
      expect(result && 'contentPlans' in result).toBe(false);
    });
  });
}
