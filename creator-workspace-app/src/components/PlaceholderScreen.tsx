import { useMemo } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useTranslation } from 'react-i18next';
import type { NavigationLabelKey } from '@/navigation/types';
import type { AppTheme } from '@/theme';
import { useTheme } from '@/theme';

interface PlaceholderScreenProps {
  /** Reused as the page H1 — same translated string as the tab's own label. */
  titleKey: NavigationLabelKey;
}

/**
 * Shared by all five P4.10 tab screens (see the screens/ folder under each src/features/<name>/)
 * — used by more than one feature, so it belongs in src/components/ per that directory's rule.
 * No fake data: title + a single generic "coming soon" engineering sentence, nothing else. Do
 * not add search, filter, FAB, or any per-feature content here — each feature replaces its own
 * screen file with real content when its milestone arrives; this component stays generic.
 */
export function PlaceholderScreen({ titleKey }: PlaceholderScreenProps) {
  const { t } = useTranslation();
  const { theme } = useTheme();
  const styles = useMemo(() => createStyles(theme), [theme]);

  return (
    <SafeAreaView style={styles.safeArea}>
      <View style={styles.container}>
        <Text style={styles.title}>{t(titleKey)}</Text>
        <Text style={styles.body}>{t('common.comingSoon')}</Text>
      </View>
    </SafeAreaView>
  );
}

function createStyles(theme: AppTheme) {
  return StyleSheet.create({
    safeArea: {
      flex: 1,
      backgroundColor: theme.colors.background,
    },
    container: {
      flex: 1,
      alignItems: 'center',
      justifyContent: 'center',
      gap: theme.spacing.space2,
      paddingHorizontal: theme.spacing.space6,
    },
    title: {
      fontSize: theme.typography.heading1.fontSize,
      lineHeight: theme.typography.heading1.lineHeight,
      fontWeight: theme.typography.heading1.fontWeight,
      color: theme.colors.textPrimary,
      textAlign: 'center',
    },
    body: {
      fontSize: theme.typography.body.fontSize,
      lineHeight: theme.typography.body.lineHeight,
      fontWeight: theme.typography.body.fontWeight,
      color: theme.colors.textSecondary,
      textAlign: 'center',
    },
  });
}
