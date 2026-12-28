import { Component, type ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { logger } from '@/lib/logger/logger';
import { lightTheme } from '@/theme';

// Engineering verification only — no Theme Provider yet (P4.5). Fixed to lightTheme for now.
const theme = lightTheme;

interface AppErrorBoundaryProps {
  children: ReactNode;
}

interface AppErrorBoundaryState {
  error: Error | null;
}

/**
 * App-level safety net so an unexpected render error shows a plain fallback instead of a
 * white screen. This is an engineering baseline, not the P3 error-state design system.
 */
export class AppErrorBoundary extends Component<AppErrorBoundaryProps, AppErrorBoundaryState> {
  override state: AppErrorBoundaryState = { error: null };

  static getDerivedStateFromError(error: Error): AppErrorBoundaryState {
    return { error };
  }

  override componentDidCatch(error: Error, info: { componentStack?: string | null }): void {
    logger.error('Unhandled render error caught by AppErrorBoundary', error, info.componentStack);
  }

  override render(): ReactNode {
    const { error } = this.state;

    if (error) {
      return (
        <View style={styles.container}>
          <Text style={styles.title}>應用程式發生未預期錯誤</Text>
          <Text style={styles.body}>請重新啟動應用程式</Text>
          {__DEV__ ? <Text style={styles.debug}>{error.message}</Text> : null}
        </View>
      );
    }

    return this.props.children;
  }
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: theme.spacing.space2,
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
  body: {
    fontSize: theme.typography.bodySmall.fontSize,
    lineHeight: theme.typography.bodySmall.lineHeight,
    fontWeight: theme.typography.bodySmall.fontWeight,
    color: theme.colors.textSecondary,
    textAlign: 'center',
  },
  debug: {
    marginTop: theme.spacing.space4,
    fontSize: theme.typography.caption.fontSize,
    lineHeight: theme.typography.caption.lineHeight,
    fontWeight: theme.typography.caption.fontWeight,
    color: theme.colors.statusDangerText,
    textAlign: 'center',
  },
});
