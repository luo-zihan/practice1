import type { SQLiteDatabase } from 'expo-sqlite';
import type {
  DatabaseMetadataRecord,
  DatabaseMetadataRepository,
  DatabaseStatusSnapshot,
} from '@/domain/repositories/DatabaseMetadataRepository';
import type { AppDrizzleClient } from '../drizzleClient';
import { readMetadataRow, upsertMetadataRow } from './metadataRow';
import { getDatabaseSchemaInfo } from '../schemaInfo';

/**
 * The one infrastructure implementation this milestone builds — see
 * src/domain/repositories/README.md for the interface/implementation split and naming
 * convention. Strips the infra-only `id` column before returning through the domain interface
 * (see `metadataRow.ts`'s `DatabaseMetadataRow` for why that field exists at all).
 */
export function createSqliteDatabaseMetadataRepository(
  drizzleClient: AppDrizzleClient,
  sqliteClient: SQLiteDatabase,
): DatabaseMetadataRepository {
  return {
    get(): DatabaseMetadataRecord | undefined {
      const row = readMetadataRow(drizzleClient);
      if (!row) return undefined;
      const { id: _id, ...record } = row;
      return record;
    },

    upsertCanonical(params: { schemaVersion: number; lastMigrationId: string | null }): void {
      upsertMetadataRow(drizzleClient, params);
    },

    getStatus(): DatabaseStatusSnapshot {
      const info = getDatabaseSchemaInfo(drizzleClient, sqliteClient);
      return {
        health: info.health,
        compatibility: info.compatibility,
        schemaVersion: info.schemaVersion,
        databaseFormatVersion: info.databaseFormatVersion,
      };
    },
  };
}
