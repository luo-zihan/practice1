import { useMemo } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useTranslation } from 'react-i18next';
import { useAppLanguage } from '@/i18n/useAppLanguage';
import type { LanguageMode } from '@/i18n/types';
import { useTheme } from '@/theme';
import type { AppTheme, ThemeMode } from '@/theme';

const THEME_MODE_OPTIONS: readonly {
  mode: ThemeMode;
  labelKey: 'theme.system' | 'theme.light' | 'theme.dark';
}[] = [
  { mode: 'system', labelKey: 'theme.system' },
  { mode: 'light', labelKey: 'theme.light' },
  { mode: 'dark', labelKey: 'theme.dark' },
];

const LANGUAGE_MODE_OPTIONS: readonly {
  mode: LanguageMode;
  labelKey:
    | 'language.system'
    | 'language.traditionalChinese'
    | 'language.simplifiedChinese'
    | 'language.english';
}[] = [
  { mode: 'system', labelKey: 'language.system' },
  { mode: 'zh-TW', labelKey: 'language.traditionalChinese' },
  { mode: 'zh-CN', labelKey: 'language.simplifiedChinese' },
  { mode: 'en', labelKey: 'language.english' },
];

export function BaselineScreen() {
  const { t } = useTranslation();
  const { theme, themeMode, setThemeMode } = useTheme();
  const { languageMode, setLanguageMode } = useAppLanguage();
  const styles = useMemo(() => createStyles(theme), [theme]);

  return (
    <SafeAreaView style={styles.safeArea}>
      <View style={styles.container}>
        <Text style={styles.title}>{t('common.appName')}</Text>
        <Text style={styles.body}>{t('baseline.engineeringReady')}</Text>
        <Text style={styles.body}>{t('baseline.phase', { phase: 'P4.1' })}</Text>

        {__DEV__ ? (
          <>
            <View style={styles.devControl}>
              <Text style={styles.devLabel}>工程驗證控制 · Theme</Text>
              <View style={styles.devButtonRow}>
                {THEME_MODE_OPTIONS.map(({ mode, labelKey }) => {
                  const active = mode === themeMode;
                  return (
                    <Pressable
                      key={mode}
                      onPress={() => setThemeMode(mode)}
                      style={[styles.devButton, active ? styles.devButtonActive : null]}
                      accessibilityRole="button"
                      accessibilityLabel={t(labelKey)}
                    >
                      <Text
                        style={[styles.devButtonText, active ? styles.devButtonTextActive : null]}
                      >
                        {t(labelKey)}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            </View>

            <View style={styles.devControl}>
              <Text style={styles.devLabel}>工程驗證控制 · Language</Text>
              <View style={styles.devButtonRow}>
                {LANGUAGE_MODE_OPTIONS.map(({ mode, labelKey }) => {
                  const active = mode === languageMode;
                  return (
                    <Pressable
                      key={mode}
                      onPress={() => setLanguageMode(mode)}
                      style={[styles.devButton, active ? styles.devButtonActive : null]}
                      accessibilityRole="button"
                      accessibilityLabel={t(labelKey)}
                    >
                      <Text
                        style={[styles.devButtonText, active ? styles.devButtonTextActive : null]}
                      >
                        {t(labelKey)}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            </View>
          </>
        ) : null}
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
      paddingHorizontal: theme.spacing.space4,
    },
    title: {
      fontSize: theme.typography.heading1.fontSize,
      lineHeight: theme.typography.heading1.lineHeight,
      fontWeight: theme.typography.heading1.fontWeight,
      color: theme.colors.textPrimary,
    },
    body: {
      fontSize: theme.typography.body.fontSize,
      lineHeight: theme.typography.body.lineHeight,
      fontWeight: theme.typography.body.fontWeight,
      color: theme.colors.textSecondary,
    },
    devControl: {
      marginTop: theme.spacing.space8,
      alignItems: 'center',
      gap: theme.spacing.space2,
    },
    devLabel: {
      fontSize: theme.typography.caption.fontSize,
      lineHeight: theme.typography.caption.lineHeight,
      fontWeight: theme.typography.caption.fontWeight,
      color: theme.colors.textMuted,
    },
    devButtonRow: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      justifyContent: 'center',
      gap: theme.spacing.space2,
    },
    devButton: {
      minHeight: theme.components.chip.minHeight,
      paddingHorizontal: theme.spacing.space3,
      justifyContent: 'center',
      alignItems: 'center',
      borderRadius: theme.radius.sm,
      borderWidth: 1,
      borderColor: theme.colors.borderDefault,
      backgroundColor: theme.colors.surfaceSecondary,
    },
    devButtonActive: {
      backgroundColor: theme.colors.actionPrimary,
      borderColor: theme.colors.actionPrimary,
    },
    devButtonText: {
      fontSize: theme.typography.label.fontSize,
      lineHeight: theme.typography.label.lineHeight,
      fontWeight: theme.typography.label.fontWeight,
      color: theme.colors.textSecondary,
    },
    devButtonTextActive: {
      color: theme.colors.actionPrimaryText,
    },
  });
}
