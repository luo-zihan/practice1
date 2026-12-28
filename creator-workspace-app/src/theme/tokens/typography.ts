import type { TextStyle } from 'react-native';

export interface TypographyToken {
  fontSize: number;
  lineHeight: number;
  fontWeight: TextStyle['fontWeight'];
}

export const typography = {
  displayLarge: { fontSize: 32, lineHeight: 40, fontWeight: '700' },
  display: { fontSize: 28, lineHeight: 36, fontWeight: '700' },
  heading1: { fontSize: 24, lineHeight: 32, fontWeight: '600' },
  heading2: { fontSize: 20, lineHeight: 28, fontWeight: '600' },
  heading3: { fontSize: 18, lineHeight: 26, fontWeight: '600' },
  bodyLarge: { fontSize: 17, lineHeight: 26, fontWeight: '400' },
  body: { fontSize: 16, lineHeight: 24, fontWeight: '400' },
  bodySmall: { fontSize: 14, lineHeight: 21, fontWeight: '400' },
  labelLarge: { fontSize: 15, lineHeight: 20, fontWeight: '500' },
  label: { fontSize: 13, lineHeight: 18, fontWeight: '500' },
  caption: { fontSize: 12, lineHeight: 17, fontWeight: '400' },
  micro: { fontSize: 11, lineHeight: 15, fontWeight: '500' },
} as const satisfies Record<string, TypographyToken>;
