import { useMemo } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { SymbolView } from 'expo-symbols';
import type { BottomTabBarProps } from 'expo-router/js-tabs';
import { useTranslation } from 'react-i18next';
import type { AppTheme } from '@/theme';
import { useTheme } from '@/theme';
import { TAB_ICON_NAMES } from './iconMap';
import { TAB_CONFIG } from './tabConfig';

/**
 * Custom tabBar renderer for `app/(tabs)/_layout.tsx`'s `<Tabs tabBar={...}>`. Deliberately
 * iterates `TAB_CONFIG` (not `state.routes`) so the rendered order is always exactly the fixed
 * today/content/ideas/calendar/profile order, independent of file-system discovery order — see
 * README "Navigation Config".
 *
 * Everything else (independent per-tab navigation state, Android back, tab re-select-to-root,
 * safe-area-aware `insets`) comes from React Navigation's bottom-tabs itself — this component
 * only renders the bar and emits the standard `tabPress` event; see README "Independent Stack
 * Per Tab" / "Tab Re-select".
 */
export function BottomTabBar({ state, navigation, insets }: BottomTabBarProps) {
  const { t } = useTranslation();
  const { theme } = useTheme();
  const styles = useMemo(() => createStyles(theme), [theme]);

  return (
    <View
      style={[styles.container, { paddingBottom: Math.max(insets.bottom, theme.spacing.space2) }]}
    >
      {TAB_CONFIG.map((tab) => {
        const routeIndex = state.routes.findIndex((route) => route.name === tab.route);
        if (routeIndex === -1) return null;

        const route = state.routes[routeIndex];
        if (!route) return null;
        const { key: routeKey, name: routeName } = route;

        const isFocused = state.index === routeIndex;
        const label = t(tab.labelKey);
        const tintColor = isFocused ? theme.colors.actionPrimary : theme.colors.textSecondary;

        function onPress() {
          const event = navigation.emit({
            type: 'tabPress',
            target: routeKey,
            canPreventDefault: true,
          });
          if (!isFocused && !event.defaultPrevented) {
            navigation.navigate(routeName);
          }
        }

        return (
          <Pressable
            key={tab.key}
            onPress={onPress}
            style={styles.tabItem}
            accessibilityRole="tab"
            accessibilityState={{ selected: isFocused }}
            accessibilityLabel={label}
          >
            <SymbolView
              name={TAB_ICON_NAMES[tab.iconKey]}
              size={theme.components.navigationIcon.size}
              tintColor={tintColor}
              fallback={<View style={styles.iconFallback} />}
              testID={`tab-icon-${tab.key}`}
            />
            <Text style={[styles.label, { color: tintColor }]}>{label}</Text>
            <View style={[styles.indicator, isFocused ? styles.indicatorActive : null]} />
          </Pressable>
        );
      })}
    </View>
  );
}

function createStyles(theme: AppTheme) {
  return StyleSheet.create({
    container: {
      flexDirection: 'row',
      height: theme.components.bottomNavigation.height,
      backgroundColor: theme.colors.surfacePrimary,
      borderTopWidth: 1,
      borderTopColor: theme.colors.borderDefault,
    },
    tabItem: {
      flex: 1,
      minHeight: theme.components.touch.minimum,
      alignItems: 'center',
      justifyContent: 'center',
      gap: theme.spacing.space1,
    },
    iconFallback: {
      width: theme.components.navigationIcon.size,
      height: theme.components.navigationIcon.size,
    },
    label: {
      fontSize: theme.typography.caption.fontSize,
      lineHeight: theme.typography.caption.lineHeight,
      fontWeight: theme.typography.caption.fontWeight,
      textAlign: 'center',
    },
    indicator: {
      width: theme.spacing.space4,
      height: theme.spacing.space1,
      borderRadius: theme.radius.full,
      backgroundColor: 'transparent',
    },
    indicatorActive: {
      backgroundColor: theme.colors.actionPrimary,
    },
  });
}
