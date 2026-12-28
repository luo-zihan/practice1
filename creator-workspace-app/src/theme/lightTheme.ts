import { deepFreeze } from '@/lib/deepFreeze';
import { lightColors } from './semantic/lightColors';
import { components } from './tokens/components';
import { dataColors } from './tokens/dataColors';
import { icons } from './tokens/icons';
import { layout } from './tokens/layout';
import { motion } from './tokens/motion';
import { radius } from './tokens/radius';
import { spacing } from './tokens/spacing';
import { typography } from './tokens/typography';
import type { AppTheme } from './types';

export const lightTheme: AppTheme = deepFreeze({
  colors: lightColors,
  spacing,
  radius,
  typography,
  layout,
  components,
  icons,
  dataColors,
  motion,
});
