import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';

export function walkSourceFiles(dir: string): string[] {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) return walkSourceFiles(fullPath);
    return /\.(ts|tsx)$/.test(entry.name) ? [fullPath] : [];
  });
}

/**
 * Uses the TypeScript compiler API (already a project dependency) instead of regex so that
 * multiline imports, `import type`, `require()`, dynamic `import()`, and re-exports are all
 * handled correctly regardless of formatting.
 */
export function extractImportSpecifiers(filePath: string, source: string): string[] {
  const sourceFile = ts.createSourceFile(
    filePath,
    source,
    ts.ScriptTarget.Latest,
    true,
    filePath.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
  );

  const specifiers: string[] = [];

  function visit(node: ts.Node) {
    if (
      (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) &&
      node.moduleSpecifier &&
      ts.isStringLiteral(node.moduleSpecifier)
    ) {
      specifiers.push(node.moduleSpecifier.text);
    } else if (
      ts.isImportEqualsDeclaration(node) &&
      ts.isExternalModuleReference(node.moduleReference) &&
      ts.isStringLiteral(node.moduleReference.expression)
    ) {
      specifiers.push(node.moduleReference.expression.text);
    } else if (ts.isCallExpression(node)) {
      const isRequireCall = ts.isIdentifier(node.expression) && node.expression.text === 'require';
      const isDynamicImport = node.expression.kind === ts.SyntaxKind.ImportKeyword;
      const [firstArg] = node.arguments;
      if ((isRequireCall || isDynamicImport) && firstArg && ts.isStringLiteral(firstArg)) {
        specifiers.push(firstArg.text);
      }
    }
    ts.forEachChild(node, visit);
  }

  visit(sourceFile);
  return specifiers;
}

export function scanDirectoryForViolations(
  dir: string,
  isForbidden: (specifier: string) => boolean,
  exclude: (filePath: string) => boolean = () => false,
): string[] {
  const violations: string[] = [];
  for (const file of walkSourceFiles(dir)) {
    if (exclude(file)) continue;
    const source = fs.readFileSync(file, 'utf8');
    for (const specifier of extractImportSpecifiers(file, source)) {
      if (isForbidden(specifier)) {
        violations.push(`${file} imports "${specifier}"`);
      }
    }
  }
  return violations;
}

const RELATIVE_SEGMENT = (segment: string) => new RegExp(`(^|\\.\\./)${segment}/`);

/**
 * Exact `@/<segment>` or `@/<segment>/...` match — never a bare `startsWith` prefix check, which
 * would also match an unrelated sibling alias sharing the same prefix (e.g. a naive
 * `startsWith('@/app')` check also matches `@/application`; see P4.9's `src/application/`,
 * added as a sibling of the pre-existing `app/` root directory).
 */
const ALIAS_SEGMENT = (segment: string) => (specifier: string) =>
  specifier === `@/${segment}` ||
  specifier.startsWith(`@/${segment}/`) ||
  RELATIVE_SEGMENT(segment).test(specifier);

export function isReactRuntimeImport(specifier: string): boolean {
  return ['react', 'react-native', 'expo-router'].some(
    (pkg) => specifier === pkg || specifier.startsWith(`${pkg}/`),
  );
}

export const isFeaturesImport = ALIAS_SEGMENT('features');
export const isAppImport = ALIAS_SEGMENT('app');
export const isDatabaseImport = ALIAS_SEGMENT('database');
export const isApplicationImport = ALIAS_SEGMENT('application');
export const isComponentsImport = ALIAS_SEGMENT('components');

export function isScreensImport(specifier: string): boolean {
  return /\/screens(\/|$)/.test(specifier) || /^screens(\/|$)/.test(specifier);
}

/**
 * Matches the i18n *React* layer: react-i18next itself, this project's I18nProvider /
 * useAppLanguage, and the `@/i18n` barrel (which re-exports both of those, so importing the
 * barrel at all is treated the same as importing them directly). Pure, React-free i18n pieces
 * (resolveAppLanguage, formatters, locale resources) are intentionally NOT matched when
 * imported by their own specific path — domain code may receive a resolved locale value or
 * format a number, it just may not call useTranslation() or depend on the Provider.
 */
/**
 * Matches an import of the composition root itself (`application/createApplication`), whether
 * via the `@/` alias or a relative path — narrower than `isApplicationImport`, which would also
 * flag legitimate imports of application layer types/use cases. Only `src/providers/` (the P4.11
 * composition root alongside `createApplication.ts` itself) may import this; see
 * `ARCHITECTURE.md` "App Initialization & Composition Root".
 */
export function isCreateApplicationImport(specifier: string): boolean {
  return /(^|\/)createApplication$/.test(specifier);
}

/**
 * Builds a matcher for "any import reaching into `domain/<segment>/` EXCEPT `<segment>/ids`" —
 * sibling domain modules may only depend on a domain's branded id types, never its entity shape,
 * factories, or mutation behavior. Shared factory behind `isCreatorEntityBehaviorImport` (P5.2)
 * and `isDiscoveryEntityBehaviorImport` (P5.3) so the same rule isn't hand-duplicated per domain
 * module. See `domain/discovery/README.md` "Cross-domain Dependency" and
 * `domain/content/README.md` "Cross-domain Imports".
 */
function entityBehaviorImportMatcher(segment: string): (specifier: string) => boolean {
  return (specifier: string) => {
    const isModule =
      specifier === `@/domain/${segment}` ||
      specifier.startsWith(`@/domain/${segment}/`) ||
      new RegExp(`(^|\\.\\./)${segment}/`).test(specifier) ||
      new RegExp(`(^|\\.\\./)${segment}$`).test(specifier);
    if (!isModule) return false;
    return !(
      specifier === `@/domain/${segment}/ids` || new RegExp(`(^|/)${segment}/ids$`).test(specifier)
    );
  };
}

/** See `entityBehaviorImportMatcher` — only `creator/ids` (CreatorProfileId/CreatorAccountId) may be imported by other domain modules. */
export const isCreatorEntityBehaviorImport = entityBehaviorImportMatcher('creator');

/** See `entityBehaviorImportMatcher` — only `discovery/ids` (IdeaId/TopicId/TrendTopicId) may be imported by other domain modules. */
export const isDiscoveryEntityBehaviorImport = entityBehaviorImportMatcher('discovery');

/**
 * Matches `domain/repositories/` (the P5.6 repository interfaces + Fakes) specifically — narrower
 * than a bare "imports domain" check, which would also flag legitimate imports of plain domain
 * entities/branded ids that Feature code is allowed to reference for prop types.
 */
export function isDomainRepositoriesImport(specifier: string): boolean {
  if (specifier === '@/domain/repositories' || specifier.startsWith('@/domain/repositories/')) {
    return true;
  }
  return /(^|\.\.\/)domain\/repositories(\/|$)/.test(specifier);
}

/** Matches `domain/repositories/testing/` (the Fakes) specifically — Fakes must never reach production Feature/application composition, only tests. */
export function isRepositoryTestingImport(specifier: string): boolean {
  if (specifier.startsWith('@/domain/repositories/testing')) return true;
  return /(^|\.\.\/)domain\/repositories\/testing(\/|$)/.test(specifier);
}

/** Matches the raw SQLite/Drizzle implementation packages directly (not `@/database/*`, which isDatabaseImport already covers). */
export function isRawDatabaseDriverImport(specifier: string): boolean {
  if (specifier === 'expo-sqlite' || specifier.startsWith('expo-sqlite/')) return true;
  return specifier === 'drizzle-orm' || specifier.startsWith('drizzle-orm/');
}

export function isI18nReactImport(specifier: string): boolean {
  if (specifier === 'react-i18next' || specifier.startsWith('react-i18next/')) return true;
  if (specifier === '@/i18n' || specifier === '@/i18n/index') return true;
  if (/(^|\.\.\/)i18n(\/index)?$/.test(specifier)) return true;
  return /(^|\/)i18n\/(I18nProvider|useAppLanguage)(\.|$)/.test(specifier);
}

const HEX_COLOR_LITERAL = /^#(?:[0-9a-fA-F]{3,4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/;
const RGB_COLOR_LITERAL = /^rgba?\(/i;

/**
 * Scans string/template literals only (via the AST, not raw text) so comments and
 * non-string code never produce false positives. Deliberately narrow: only exact hex color
 * literals and rgb()/rgba() calls are flagged — spacing/radius numbers are not checked here
 * because a reliable automated rule can't tell a padding value from `flex`, `opacity`,
 * `zIndex`, or animation math (see src/theme/README.md).
 */
export function scanForHardcodedColorLiterals(
  dir: string,
  exclude: (filePath: string) => boolean = () => false,
): string[] {
  const violations: string[] = [];

  for (const file of walkSourceFiles(dir)) {
    if (exclude(file)) continue;
    const source = fs.readFileSync(file, 'utf8');
    const sourceFile = ts.createSourceFile(
      file,
      source,
      ts.ScriptTarget.Latest,
      true,
      file.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
    );

    function visit(node: ts.Node) {
      if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
        const text = node.text;
        if (HEX_COLOR_LITERAL.test(text) || RGB_COLOR_LITERAL.test(text)) {
          violations.push(`${file}: "${text}"`);
        }
      }
      ts.forEachChild(node, visit);
    }

    visit(sourceFile);
  }

  return violations;
}
