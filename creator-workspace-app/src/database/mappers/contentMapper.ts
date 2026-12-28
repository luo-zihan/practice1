import type { InferInsertModel, InferSelectModel } from 'drizzle-orm';
import {
  rehydrateContentPlan,
  rehydrateContentSeries,
  type ContentPlanSnapshot,
  type ContentSeriesSnapshot,
} from '@/domain/content/factories';
import type { ContentPlan } from '@/domain/content/ContentPlan';
import type { ContentSeries } from '@/domain/content/ContentSeries';
import { contentPlans, contentSeries } from '../schema/contentSchema';
import { mapRowOrThrow } from './errors';
import { assertArchivedAtConsistency, assertKnownEnumValue } from './rowGuards';

export type ContentSeriesRow = InferSelectModel<typeof contentSeries>;
export type NewContentSeriesRow = InferInsertModel<typeof contentSeries>;
export type ContentPlanRow = InferSelectModel<typeof contentPlans>;
export type NewContentPlanRow = InferInsertModel<typeof contentPlans>;

/**
 * `ContentSeriesStatus`/`ContentRecordStatus` have no exported `isX()`/array in
 * `domain/content/` — same gap as `creatorMapper.ts`, same reasoning. Unlike
 * `ContentSeriesStatus`, `rehydrateContentPlan()` DOES already check `recordStatus`/`archivedAt`
 * consistency itself (`assertRecordStatusArchivedAtConsistency`, `domain/content/validation.ts`)
 * — so `fromContentPlanRow()` below only adds the enum-membership guard, not a second consistency
 * check that would just duplicate domain's own. `contentType`/`lifecycleStage` are NOT re-checked
 * here at all — `rehydrateContentPlan()` already validates both itself (`toContentType()`,
 * `isContentLifecycleStage()`), so duplicating that check here would just be dead code.
 */
const CONTENT_SERIES_STATUSES = ['ACTIVE', 'ARCHIVED'] as const;
const CONTENT_RECORD_STATUSES = ['ACTIVE', 'PAUSED', 'CANCELLED', 'ARCHIVED'] as const;

export function toContentSeriesRow(entity: ContentSeries): NewContentSeriesRow {
  return {
    id: entity.id,
    creatorProfileId: entity.creatorProfileId,
    creatorAccountId: entity.creatorAccountId,
    name: entity.name,
    description: entity.description,
    status: entity.status,
    createdAt: entity.createdAt,
    updatedAt: entity.updatedAt,
    archivedAt: entity.archivedAt,
    deletedAt: entity.deletedAt,
  };
}

export function fromContentSeriesRow(row: ContentSeriesRow): ContentSeries {
  return mapRowOrThrow('content_series', row, (r): ContentSeries => {
    assertKnownEnumValue(r.status, CONTENT_SERIES_STATUSES, 'ContentSeries status');
    assertArchivedAtConsistency(r.status, r.archivedAt, 'ARCHIVED');
    const snapshot: ContentSeriesSnapshot = {
      id: r.id,
      creatorProfileId: r.creatorProfileId,
      creatorAccountId: r.creatorAccountId,
      name: r.name,
      description: r.description,
      status: r.status as ContentSeriesSnapshot['status'],
      createdAt: r.createdAt,
      updatedAt: r.updatedAt,
      archivedAt: r.archivedAt,
      deletedAt: r.deletedAt,
    };
    return rehydrateContentSeries(snapshot);
  });
}

export function toContentPlanRow(entity: ContentPlan): NewContentPlanRow {
  return {
    id: entity.id,
    creatorProfileId: entity.creatorProfileId,
    creatorAccountId: entity.creatorAccountId,
    seriesId: entity.seriesId,
    topicId: entity.topicId,
    title: entity.title,
    contentType: entity.contentType,
    lifecycleStage: entity.lifecycleStage,
    recordStatus: entity.recordStatus,
    plannedPublishAt: entity.plannedPublishAt,
    createdAt: entity.createdAt,
    updatedAt: entity.updatedAt,
    archivedAt: entity.archivedAt,
    deletedAt: entity.deletedAt,
  };
}

export function fromContentPlanRow(row: ContentPlanRow): ContentPlan {
  return mapRowOrThrow('content_plans', row, (r): ContentPlan => {
    assertKnownEnumValue(r.recordStatus, CONTENT_RECORD_STATUSES, 'ContentPlan recordStatus');
    const snapshot: ContentPlanSnapshot = {
      id: r.id,
      creatorProfileId: r.creatorProfileId,
      creatorAccountId: r.creatorAccountId,
      seriesId: r.seriesId,
      topicId: r.topicId,
      title: r.title,
      contentType: r.contentType,
      plannedPublishAt: r.plannedPublishAt,
      lifecycleStage: r.lifecycleStage,
      recordStatus: r.recordStatus as ContentPlanSnapshot['recordStatus'],
      createdAt: r.createdAt,
      updatedAt: r.updatedAt,
      archivedAt: r.archivedAt,
      deletedAt: r.deletedAt,
    };
    return rehydrateContentPlan(snapshot);
  });
}
