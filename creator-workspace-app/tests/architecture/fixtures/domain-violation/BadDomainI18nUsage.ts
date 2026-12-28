// Deliberately violates the domain/ boundary (imports the i18n React layer) so
// dependency-boundaries.test.ts can prove the guard actually detects this specific violation.
// This file is test-only fixture code, never imported by production source.
import { useTranslation } from 'react-i18next';

export function badDomainTranslationUsage() {
  const { t } = useTranslation();
  return t('common.appName');
}
