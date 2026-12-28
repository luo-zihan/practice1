/**
 * Component size tokens only — no Button/Card/etc. components are built here (P4.4 scope).
 */
export const components = {
  button: {
    heightDefault: 52,
    heightLarge: 56,
    heightMinimum: 48,
    radius: 14,
  },
  input: {
    minHeight: 52,
    radius: 14,
  },
  checkbox: {
    size: 22,
  },
  radio: {
    size: 22,
  },
  chip: {
    minHeight: 36,
  },
  iconButton: {
    size: 48,
  },
  touch: {
    minimum: 48,
  },
  card: {
    radiusDefault: 16,
    radiusEmphasis: 20,
    paddingCompact: 12,
    paddingDefault: 16,
    paddingEmphasis: 20,
    gap: 12,
  },
  badge: {
    height: 26,
    radius: 8,
    paddingHorizontal: 8,
  },
  bottomNavigation: {
    height: 68,
  },
  navigationIcon: {
    size: 24,
  },
  bottomSheet: {
    radius: 24,
  },
  dialog: {
    maxWidth: 560,
  },
} as const;
