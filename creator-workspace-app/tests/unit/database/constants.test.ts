import { describe, expect, it } from 'vitest';
import appJson from '../../../app.json';
import { APP_VERSION, DATABASE_FILE_NAME, DATABASE_FORMAT_VERSION } from '@/database/constants';

describe('database constants', () => {
  it('uses a product-specific database file name, not a generic placeholder', () => {
    expect(DATABASE_FILE_NAME).toBe('creator-workspace.db');
    expect(['test.db', 'app.db', 'database.db']).not.toContain(DATABASE_FILE_NAME);
  });

  it('starts the database format version at 1', () => {
    expect(DATABASE_FORMAT_VERSION).toBe(1);
    expect(Number.isInteger(DATABASE_FORMAT_VERSION)).toBe(true);
  });

  it('APP_VERSION is a distinct version axis from DATABASE_FORMAT_VERSION (semver-shaped string, not the format integer)', () => {
    expect(typeof APP_VERSION).toBe('string');
    expect(APP_VERSION).toMatch(/^\d+\.\d+\.\d+$/);
  });

  it('APP_VERSION stays in sync with app.json expo.version (hand-maintained, not runtime-read)', () => {
    expect(APP_VERSION).toBe(appJson.expo.version);
  });
});
