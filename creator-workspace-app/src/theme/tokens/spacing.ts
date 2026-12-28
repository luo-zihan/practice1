/**
 * 4dp-based spacing scale. Semantic aliases map to the same approved numeric steps —
 * never introduce a value outside this table (no 13, 17, 27, 35, ...).
 */
export const spacing = {
  space0: 0,
  space1: 4,
  space2: 8,
  space3: 12,
  space4: 16,
  space5: 20,
  space6: 24,
  space8: 32,
  space10: 40,
  space12: 48,
  space16: 64,
} as const;

export const spacingAlias = {
  none: spacing.space0,
  xs: spacing.space1,
  sm: spacing.space2,
  md: spacing.space4,
  lg: spacing.space6,
  xl: spacing.space8,
  xxl: spacing.space12,
} as const;
