import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  isAppImport,
  isApplicationImport,
  isComponentsImport,
  isCreateApplicationImport,
  isCreatorEntityBehaviorImport,
  isDatabaseImport,
  isDiscoveryEntityBehaviorImport,
  isDomainRepositoriesImport,
  isFeaturesImport,
  isI18nReactImport,
  isRawDatabaseDriverImport,
  isReactRuntimeImport,
  isRepositoryTestingImport,
  isScreensImport,
  scanDirectoryForViolations,
  walkSourceFiles,
} from './scan';

const projectRoot = path.resolve(__dirname, '..', '..');
const src = (...segments: string[]) => path.join(projectRoot, 'src', ...segments);

describe('architecture dependency boundaries', () => {
  it('domain/ does not import react, react-native, expo-router, features, app, application, the i18n React layer, or raw database drivers', () => {
    const violations = scanDirectoryForViolations(
      src('domain'),
      (s) =>
        isReactRuntimeImport(s) ||
        isFeaturesImport(s) ||
        isAppImport(s) ||
        isApplicationImport(s) ||
        isDatabaseImport(s) ||
        isI18nReactImport(s) ||
        isRawDatabaseDriverImport(s),
    );
    expect(violations).toEqual([]);
  });

  it('domain/repositories/ (repository interfaces) does not import infrastructure — the interface must be expressible without SQLite/Drizzle existing', () => {
    const violations = scanDirectoryForViolations(
      src('domain', 'repositories'),
      (s) => isDatabaseImport(s) || isRawDatabaseDriverImport(s),
    );
    expect(violations).toEqual([]);
  });

  it('domain/creator/ (P5.1: CreatorProfile/CreatorAccount) does not import react, react-native, expo-router, raw database drivers, features, or application implementation — pure domain, independently testable without any infrastructure or UI existing', () => {
    const violations = scanDirectoryForViolations(
      src('domain', 'creator'),
      (s) =>
        isReactRuntimeImport(s) ||
        isFeaturesImport(s) ||
        isAppImport(s) ||
        isApplicationImport(s) ||
        isDatabaseImport(s) ||
        isRawDatabaseDriverImport(s),
    );
    expect(violations).toEqual([]);
  });

  it('domain/discovery/ (P5.2: Idea/Topic/TrendTopic) does not import react, react-native, expo-router, raw database drivers, database, features, or application implementation', () => {
    const violations = scanDirectoryForViolations(
      src('domain', 'discovery'),
      (s) =>
        isReactRuntimeImport(s) ||
        isFeaturesImport(s) ||
        isAppImport(s) ||
        isApplicationImport(s) ||
        isDatabaseImport(s) ||
        isRawDatabaseDriverImport(s),
    );
    expect(violations).toEqual([]);
  });

  it('domain/discovery/ only depends on the branded CreatorProfileId/CreatorAccountId types from domain/creator/ids — never CreatorProfile/CreatorAccount entity shape, factories, or mutation behavior', () => {
    const violations = scanDirectoryForViolations(
      src('domain', 'discovery'),
      isCreatorEntityBehaviorImport,
    );
    expect(violations).toEqual([]);
  });

  it('domain/content/ (P5.3: ContentSeries/ContentPlan) does not import react, react-native, expo-router, raw database drivers, database, features, or application implementation', () => {
    const violations = scanDirectoryForViolations(
      src('domain', 'content'),
      (s) =>
        isReactRuntimeImport(s) ||
        isFeaturesImport(s) ||
        isAppImport(s) ||
        isApplicationImport(s) ||
        isDatabaseImport(s) ||
        isRawDatabaseDriverImport(s),
    );
    expect(violations).toEqual([]);
  });

  it('domain/content/ only depends on branded id types from creator/ids and discovery/ids — never CreatorProfile/CreatorAccount/Idea/Topic/TrendTopic entity shape, factories, or mutation behavior', () => {
    const creatorViolations = scanDirectoryForViolations(
      src('domain', 'content'),
      isCreatorEntityBehaviorImport,
    );
    const discoveryViolations = scanDirectoryForViolations(
      src('domain', 'content'),
      isDiscoveryEntityBehaviorImport,
    );
    expect(creatorViolations).toEqual([]);
    expect(discoveryViolations).toEqual([]);
  });

  it('domain/policies/ (P5.8: cross-entity Domain Policies) does not import react, react-native, expo-router, raw database drivers, features, or application implementation — a policy is a pure function of already-loaded entities, never a use case itself', () => {
    const violations = scanDirectoryForViolations(
      src('domain', 'policies'),
      (s) =>
        isReactRuntimeImport(s) ||
        isFeaturesImport(s) ||
        isAppImport(s) ||
        isApplicationImport(s) ||
        isDatabaseImport(s) ||
        isRawDatabaseDriverImport(s),
    );
    expect(violations).toEqual([]);
  });

  it('database/ does not import screens, app, features, shared components, React UI, or the i18n React layer', () => {
    const violations = scanDirectoryForViolations(
      src('database'),
      (s) =>
        isScreensImport(s) ||
        isAppImport(s) ||
        isFeaturesImport(s) ||
        isComponentsImport(s) ||
        isReactRuntimeImport(s) ||
        isI18nReactImport(s),
    );
    expect(violations).toEqual([]);
  });

  it('application/ does not import react, react-native, expo-router, screens, components, or raw database drivers (except the composition root, which is explicitly allowed to wire infrastructure)', () => {
    const violations = scanDirectoryForViolations(
      src('application'),
      (s) =>
        isReactRuntimeImport(s) ||
        isScreensImport(s) ||
        isComponentsImport(s) ||
        isRawDatabaseDriverImport(s),
      (filePath) => filePath.endsWith(path.join('application', 'createApplication.ts')),
    );
    expect(violations).toEqual([]);
  });

  it('application/ does not import `@/database` at all (P5.5) — Drizzle table definitions (schema/) and row mappers (mappers/) live in the database layer; application depends only on domain repository interfaces, never on persistence implementation. Two narrow, pre-existing, documented exceptions: the composition root (wires infrastructure) and errors/mapDatabaseErrorToApplicationError.ts (imports only the DatabaseError type/class for boundary translation, see that file doc comment)', () => {
    const violations = scanDirectoryForViolations(
      src('application'),
      isDatabaseImport,
      (filePath) =>
        filePath.endsWith(path.join('application', 'createApplication.ts')) ||
        filePath.endsWith(
          path.join('application', 'errors', 'mapDatabaseErrorToApplicationError.ts'),
        ),
    );
    expect(violations).toEqual([]);
  });

  it('shared components/ does not import features/ or database/', () => {
    const violations = scanDirectoryForViolations(
      src('components'),
      (s) => isFeaturesImport(s) || isDatabaseImport(s),
    );
    expect(violations).toEqual([]);
  });

  it('features/ does not import raw database drivers (expo-sqlite, drizzle-orm)', () => {
    const violations = scanDirectoryForViolations(src('features'), isRawDatabaseDriverImport);
    expect(violations).toEqual([]);
  });

  it('features/ does not import the database implementation (`@/database`) directly — only through ApplicationProvider/useApplication (P4.11, see src/providers/README.md)', () => {
    const violations = scanDirectoryForViolations(src('features'), isDatabaseImport);
    expect(violations).toEqual([]);
  });

  it('features/ does not import the composition root (`application/createApplication`) — only `src/providers/` is allowed to compose the Application instance', () => {
    const violations = scanDirectoryForViolations(src('features'), isCreateApplicationImport);
    expect(violations).toEqual([]);
  });

  it('features/ does not import `domain/repositories/` (P5.6) — repositories are internal infrastructure; Feature code only reaches data through ApplicationProvider/useApplication()', () => {
    const violations = scanDirectoryForViolations(src('features'), isDomainRepositoriesImport);
    expect(violations).toEqual([]);
  });

  it('features/ and application/ do not import `domain/repositories/testing/` (P5.6) — Fakes are test-only and must never reach production Feature/application composition', () => {
    const featuresViolations = scanDirectoryForViolations(
      src('features'),
      isRepositoryTestingImport,
    );
    const applicationViolations = scanDirectoryForViolations(
      src('application'),
      isRepositoryTestingImport,
    );
    expect(featuresViolations).toEqual([]);
    expect(applicationViolations).toEqual([]);
  });

  it('theme/ does not import the database implementation or a raw database driver (P4.11: Theme Provider must never depend on database)', () => {
    const violations = scanDirectoryForViolations(
      src('theme'),
      (s) => isDatabaseImport(s) || isRawDatabaseDriverImport(s),
    );
    expect(violations).toEqual([]);
  });

  it('i18n/ does not import the database implementation or a raw database driver (P4.11: I18n Provider must never depend on database)', () => {
    const violations = scanDirectoryForViolations(
      src('i18n'),
      (s) => isDatabaseImport(s) || isRawDatabaseDriverImport(s),
    );
    expect(violations).toEqual([]);
  });

  it('shared lib/ does not import features/ or screens/', () => {
    const violations = scanDirectoryForViolations(
      src('lib'),
      (s) => isFeaturesImport(s) || isScreensImport(s),
    );
    expect(violations).toEqual([]);
  });

  it('app/ routes do not directly import database implementation, raw database drivers, application (use case) implementation, or domain repositories (P5.6)', () => {
    const violations = scanDirectoryForViolations(
      path.join(projectRoot, 'app'),
      (s) =>
        isDatabaseImport(s) ||
        isRawDatabaseDriverImport(s) ||
        isApplicationImport(s) ||
        isDomainRepositoriesImport(s),
    );
    expect(violations).toEqual([]);
  });

  it('navigation/ does not import database/ or features/ — it is a shared, non-feature layer (see src/navigation/README.md)', () => {
    const violations = scanDirectoryForViolations(
      src('navigation'),
      (s) => isDatabaseImport(s) || isRawDatabaseDriverImport(s) || isFeaturesImport(s),
    );
    expect(violations).toEqual([]);
  });

  it('app/index.tsx no longer imports BaselineScreen — it is not the production root anymore (see src/navigation/README.md "Route Structure")', () => {
    const violations = scanDirectoryForViolations(
      path.join(projectRoot, 'app'),
      (s) => s.includes('features/baseline') || s.includes('features\\baseline'),
    );
    expect(violations).toEqual([]);
  });

  it('route files under app/ stay thin (≤ 20 lines) — screen implementation belongs in src/features/', () => {
    const files = walkSourceFiles(path.join(projectRoot, 'app'));
    const thick = files
      .map((file) => ({ file, lines: fs.readFileSync(file, 'utf8').split('\n').length }))
      .filter(({ lines }) => lines > 20);
    expect(thick).toEqual([]);
  });

  it('guard sanity check: a deliberately violating fixture is actually detected', () => {
    const fixtureDir = path.join(__dirname, 'fixtures', 'domain-violation');
    const violations = scanDirectoryForViolations(
      fixtureDir,
      (s) => isReactRuntimeImport(s) || isFeaturesImport(s),
    );
    expect(violations.length).toBeGreaterThan(0);
  });

  it('guard sanity check: a deliberate i18n React-layer violation in domain is actually detected', () => {
    const fixtureDir = path.join(__dirname, 'fixtures', 'domain-violation');
    const violations = scanDirectoryForViolations(fixtureDir, isI18nReactImport);
    expect(violations.length).toBeGreaterThan(0);
  });

  it('guard sanity check: a deliberate raw-database-driver violation in features is actually detected', () => {
    const fixtureDir = path.join(__dirname, 'fixtures', 'features-violation');
    const violations = scanDirectoryForViolations(fixtureDir, isRawDatabaseDriverImport);
    expect(violations.length).toBeGreaterThan(0);
  });

  it('guard sanity check: a deliberate domain -> application violation is actually detected', () => {
    const fixtureDir = path.join(__dirname, 'fixtures', 'domain-violation');
    const violations = scanDirectoryForViolations(fixtureDir, isApplicationImport);
    expect(violations.length).toBeGreaterThan(0);
  });

  it('guard sanity check: a deliberate domain -> business schema violation is actually detected (P5.5)', () => {
    const fixtureDir = path.join(__dirname, 'fixtures', 'domain-violation');
    const violations = scanDirectoryForViolations(fixtureDir, isDatabaseImport);
    expect(violations.some((v) => v.includes('BadDomainSchemaUsage.ts'))).toBe(true);
  });

  it('guard sanity check: a deliberate React-runtime violation in application is actually detected', () => {
    const fixtureDir = path.join(__dirname, 'fixtures', 'application-violation');
    const violations = scanDirectoryForViolations(fixtureDir, isReactRuntimeImport);
    expect(violations.length).toBeGreaterThan(0);
  });

  it('guard sanity check: a deliberate application -> business schema violation is actually detected (P5.5)', () => {
    const fixtureDir = path.join(__dirname, 'fixtures', 'application-violation');
    const violations = scanDirectoryForViolations(fixtureDir, isDatabaseImport);
    expect(violations.some((v) => v.includes('BadApplicationSchemaUsage.ts'))).toBe(true);
  });

  it('guard sanity check: a deliberate database -> features violation is actually detected', () => {
    const fixtureDir = path.join(__dirname, 'fixtures', 'database-violation');
    const violations = scanDirectoryForViolations(fixtureDir, isFeaturesImport);
    expect(violations.length).toBeGreaterThan(0);
  });

  it('composition root carve-out: excluding application/createApplication.ts is the ONLY way its infrastructure imports pass — without the exclude, the same scan would flag it', () => {
    const violations = scanDirectoryForViolations(src('application'), isRawDatabaseDriverImport);
    expect(violations.some((v) => v.includes('createApplication.ts'))).toBe(true);
  });

  it('guard sanity check: a deliberate features -> database violation is actually detected', () => {
    const fixtureDir = path.join(__dirname, 'fixtures', 'features-violation');
    const violations = scanDirectoryForViolations(fixtureDir, isDatabaseImport);
    expect(violations.some((v) => v.includes('BadFeatureDatabaseImportUsage.ts'))).toBe(true);
  });

  it('guard sanity check: a deliberate features -> createApplication violation is actually detected', () => {
    const fixtureDir = path.join(__dirname, 'fixtures', 'features-violation');
    const violations = scanDirectoryForViolations(fixtureDir, isCreateApplicationImport);
    expect(violations.some((v) => v.includes('BadFeatureCreateApplicationUsage.ts'))).toBe(true);
  });

  it('guard sanity check: a deliberate features -> domain/repositories violation is actually detected (P5.6)', () => {
    const fixtureDir = path.join(__dirname, 'fixtures', 'features-violation');
    const violations = scanDirectoryForViolations(fixtureDir, isDomainRepositoriesImport);
    expect(violations.some((v) => v.includes('BadFeatureRepositoryUsage.ts'))).toBe(true);
  });

  it('guard sanity check: a deliberate features -> testing Fake repository violation is actually detected (P5.6)', () => {
    const fixtureDir = path.join(__dirname, 'fixtures', 'features-violation');
    const violations = scanDirectoryForViolations(fixtureDir, isRepositoryTestingImport);
    expect(violations.some((v) => v.includes('BadFeatureFakeRepositoryUsage.ts'))).toBe(true);
  });

  it('guard sanity check: a deliberate application -> testing Fake repository violation is actually detected (P5.6)', () => {
    const fixtureDir = path.join(__dirname, 'fixtures', 'application-violation');
    const violations = scanDirectoryForViolations(fixtureDir, isRepositoryTestingImport);
    expect(violations.some((v) => v.includes('BadApplicationFakeRepositoryUsage.ts'))).toBe(true);
  });

  it('guard sanity check: a deliberate theme -> database violation is actually detected', () => {
    const fixtureDir = path.join(__dirname, 'fixtures', 'theme-violation');
    const violations = scanDirectoryForViolations(fixtureDir, isDatabaseImport);
    expect(violations.length).toBeGreaterThan(0);
  });

  it('guard sanity check: a deliberate i18n -> database violation is actually detected', () => {
    const fixtureDir = path.join(__dirname, 'fixtures', 'i18n-violation');
    const violations = scanDirectoryForViolations(fixtureDir, isDatabaseImport);
    expect(violations.length).toBeGreaterThan(0);
  });

  it('providers/ (the P4.11 composition root, alongside application/createApplication.ts) really does import both `@/database` and `application/createApplication` — it is deliberately exempt from the features/theme/i18n checks above, not accidentally missed by them', () => {
    const databaseImports = scanDirectoryForViolations(src('providers'), isDatabaseImport);
    const compositionImports = scanDirectoryForViolations(
      src('providers'),
      isCreateApplicationImport,
    );
    expect(databaseImports.length).toBeGreaterThan(0);
    expect(compositionImports.length).toBeGreaterThan(0);
  });

  it('guard sanity check: a deliberate discovery -> react violation is actually detected', () => {
    const fixtureDir = path.join(__dirname, 'fixtures', 'discovery-violation');
    const violations = scanDirectoryForViolations(fixtureDir, isReactRuntimeImport);
    expect(violations.some((v) => v.includes('BadDiscoveryReactUsage.ts'))).toBe(true);
  });

  it('guard sanity check: a deliberate discovery -> creator-entity-behavior violation is actually detected', () => {
    const fixtureDir = path.join(__dirname, 'fixtures', 'discovery-violation');
    const violations = scanDirectoryForViolations(fixtureDir, isCreatorEntityBehaviorImport);
    expect(violations.some((v) => v.includes('BadDiscoveryCreatorEntityUsage.ts'))).toBe(true);
  });

  it('guard sanity check: a deliberate content -> react violation is actually detected', () => {
    const fixtureDir = path.join(__dirname, 'fixtures', 'content-violation');
    const violations = scanDirectoryForViolations(fixtureDir, isReactRuntimeImport);
    expect(violations.some((v) => v.includes('BadContentReactUsage.ts'))).toBe(true);
  });

  it('guard sanity check: a deliberate content -> creator-entity-behavior violation is actually detected', () => {
    const fixtureDir = path.join(__dirname, 'fixtures', 'content-violation');
    const violations = scanDirectoryForViolations(fixtureDir, isCreatorEntityBehaviorImport);
    expect(violations.some((v) => v.includes('BadContentCreatorEntityUsage.ts'))).toBe(true);
  });

  it('guard sanity check: a deliberate content -> discovery-entity-behavior violation is actually detected', () => {
    const fixtureDir = path.join(__dirname, 'fixtures', 'content-violation');
    const violations = scanDirectoryForViolations(fixtureDir, isDiscoveryEntityBehaviorImport);
    expect(violations.some((v) => v.includes('BadContentDiscoveryEntityUsage.ts'))).toBe(true);
  });
});
