/**
 * Primitive color tokens — raw values only, no meaning attached. Locked in P3; do not edit
 * hex values here. Production UI must not reference these directly — go through
 * `src/theme/semantic/` (`theme.colors.*`) instead.
 */
export const brand = {
  50: '#F4F2FB',
  100: '#E9E5F8',
  200: '#D5CEF0',
  300: '#B8ADE3',
  400: '#9889D3',
  500: '#7869BE',
  600: '#6557AA',
  700: '#51458D',
  800: '#40376F',
  900: '#302A51',
} as const;

export const success = {
  50: '#EDF8F4',
  100: '#D6EEE5',
  300: '#8FC8B4',
  500: '#4E9B82',
  600: '#3F806B',
  700: '#336655',
} as const;

export const warning = {
  50: '#FFF8E8',
  100: '#FCECC4',
  300: '#E8C46B',
  500: '#B88628',
  600: '#966D20',
  700: '#755418',
} as const;

export const danger = {
  50: '#FDF1F1',
  100: '#F8DADA',
  300: '#DF9999',
  500: '#B85C5C',
  600: '#994747',
  700: '#793737',
} as const;

export const info = {
  50: '#EEF5FA',
  100: '#D9E9F4',
  300: '#91B8D2',
  500: '#4F88AD',
  600: '#3E6F91',
  700: '#315873',
} as const;

export const neutral = {
  0: '#FFFFFF',
  25: '#FCFBFD',
  50: '#F8F7FA',
  100: '#F1F0F4',
  200: '#E4E2E8',
  300: '#CFCCD5',
  400: '#AAA6B2',
  500: '#817C89',
  600: '#625E69',
  700: '#484550',
  800: '#302E36',
  900: '#201E25',
} as const;

export const colorPrimitives = { brand, success, warning, danger, info, neutral } as const;
