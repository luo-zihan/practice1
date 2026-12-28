import { useMemo } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import type { AppTheme } from '@/theme';
import { useTheme } from '@/theme';
import type { StartupBlockedReasonCode, StartupState } from './startup/startupState';

type NonReadyStartupState = Exclude<StartupState, { status: 'READY' }>;

interface StartupScreenProps {
  readonly state: NonReadyStartupState;
  readonly onRetry: () => void;
}

type BlockedDetailKey = 'startup.blocked.newerDatabase' | 'startup.blocked.corruptedDatabase';

/** Only these two BLOCKED reasons get an extra explanatory line (see ARCHITECTURE.md "Blocked Database"); the others fall back to the generic startup.blocked.description. */
const BLOCKED_DETAIL_KEY: Partial<Record<StartupBlockedReasonCode, BlockedDetailKey>> = {
  INCOMPATIBLE_NEWER_DATABASE: 'startup.blocked.newerDatabase',
  METADATA_CORRUPTED: 'startup.blocked.corruptedDatabase',
};

/**
 * Engineering-baseline startup UI for INITIALIZING / FAILED / BLOCKED — not the full P3 error
 * design system, but uses real theme tokens (never a bare white screen) and real i18n keys
 * (never hardcoded literals), unlike AppErrorBoundary which deliberately avoids both because it
 * must survive Theme/I18n themselves crashing. This screen only renders once Theme/I18n are
 * already known-good (see src/providers/README.md).
 */
export function StartupScreen({ state, onRetry }: StartupScreenProps) {
  const { theme } = useTheme();
  const { t } = useTranslation();
  const styles = useMemo(() => createStyles(theme), [theme]);

  if (state.status === 'FAILED') {
    return (
      <View style={styles.container} testID="startup-screen-failed">
        <Text style={styles.title}>{t('startup.failed.title')}</Text>
        <Text style={styles.description}>{t('startup.failed.description')}</Text>
        <Pressable onPress={onRetry} style={styles.button} accessibilityRole="button">
          <Text style={styles.buttonLabel}>{t('common.retry')}</Text>
        </Pressable>
      </View>
    );
  }

  if (state.status === 'BLOCKED') {
    const detailKey = BLOCKED_DETAIL_KEY[state.reason.code];
    return (
      <View style={styles.container} testID="startup-screen-blocked">
        <Text style={styles.title}>{t('startup.blocked.title')}</Text>
        <Text style={styles.description}>{t('startup.blocked.description')}</Text>
        {detailKey ? <Text style={styles.description}>{t(detailKey)}</Text> : null}
        <Pressable onPress={onRetry} style={styles.button} accessibilityRole="button">
          <Text style={styles.buttonLabel}>{t('startup.blocked.recheck')}</Text>
        </Pressable>
      </View>
    );
  }

  // UNINITIALIZED / INITIALIZING
  return (
    <View style={styles.container} testID="startup-screen-initializing">
      <ActivityIndicator color={theme.colors.actionPrimary} />
      <Text style={styles.title}>{t('startup.initializing.title')}</Text>
      <Text style={styles.description}>{t('startup.initializing.description')}</Text>
    </View>
  );
}

function createStyles(theme: AppTheme) {
  return StyleSheet.create({
    container: {
      flex: 1,
      alignItems: 'center',
      justifyContent: 'center',
      gap: theme.spacing.space3,
      paddingHorizontal: theme.spacing.space6,
      backgroundColor: theme.colors.surfacePrimary,
    },
    title: {
      fontSize: theme.typography.heading3.fontSize,
      lineHeight: theme.typography.heading3.lineHeight,
      fontWeight: theme.typography.heading3.fontWeight,
      color: theme.colors.textPrimary,
      textAlign: 'center',
    },
    description: {
      fontSize: theme.typography.bodySmall.fontSize,
      lineHeight: theme.typography.bodySmall.lineHeight,
      fontWeight: theme.typography.bodySmall.fontWeight,
      color: theme.colors.textSecondary,
      textAlign: 'center',
    },
    button: {
      marginTop: theme.spacing.space4,
      minHeight: theme.components.touch.minimum,
      paddingHorizontal: theme.spacing.space6,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: theme.radius.md,
      backgroundColor: theme.colors.actionPrimary,
    },
    buttonLabel: {
      fontSize: theme.typography.bodySmall.fontSize,
      lineHeight: theme.typography.bodySmall.lineHeight,
      fontWeight: theme.typography.bodySmall.fontWeight,
      color: theme.colors.actionPrimaryText,
    },
  });
}
