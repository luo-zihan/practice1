/** Production SQLite database file name. Not "app.db"/"database.db" — specific to this product. */
export const DATABASE_FILE_NAME = 'creator-workspace.db';

/**
 * App-level database format version — distinct from the migration id/version tracked by
 * drizzle's own `__drizzle_migrations` table. This is a coarser, product-facing number for
 * compatibility checks (e.g. "can this build read a database written by an older build?"),
 * not a 1:1 mirror of how many migrations have run. Bump only when the format itself changes
 * in a way that matters beyond "one more migration ran".
 */
export const DATABASE_FORMAT_VERSION = 1;

/**
 * Expo Router app release version — kept in sync with `app.json`'s `expo.version` by hand (not
 * read at runtime; database/ intentionally avoids a value-import of expo-constants, which pulls
 * in react-native and would break the Vitest test layer — see README "Testing Strategy").
 * Deliberately a THIRD, distinct number from DATABASE_FORMAT_VERSION and schema/migration
 * version: an app release can ship with no schema change at all, and vice versa a schema
 * change doesn't require a version bump. Only used for the (not-yet-implemented) backup
 * manifest contract — see `backup/backupManifest.ts`.
 */
export const APP_VERSION = '1.0.0';
