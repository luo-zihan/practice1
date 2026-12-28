import { render } from '@testing-library/react-native';
import { I18nProvider } from '@/i18n/I18nProvider';
import { StartupScreen } from '@/providers/StartupScreen';
import { StartupBlockedReason, StartupError } from '@/providers/startup/startupState';
import { ThemeProvider } from '@/theme/ThemeProvider';
import { useTheme } from '@/theme/useTheme';

const noop = () => {};

const initializingState = { status: 'INITIALIZING' } as const;
const failedState = { status: 'FAILED', error: new StartupError('DATABASE_OPEN_FAILED') } as const;
const blockedNewerState = {
  status: 'BLOCKED',
  reason: new StartupBlockedReason('INCOMPATIBLE_NEWER_DATABASE'),
} as const;
const blockedCorruptedState = {
  status: 'BLOCKED',
  reason: new StartupBlockedReason('METADATA_CORRUPTED'),
} as const;

describe('StartupScreen — languages', () => {
  it('renders zh-TW copy', async () => {
    const { getByText } = await render(
      <ThemeProvider initialThemeMode="light">
        <I18nProvider initialLanguageMode="zh-TW">
          <StartupScreen state={initializingState} onRetry={noop} />
        </I18nProvider>
      </ThemeProvider>,
    );
    expect(getByText('正在啟動')).toBeTruthy();
  });

  it('renders zh-CN copy, distinct from zh-TW', async () => {
    const { getByText } = await render(
      <ThemeProvider initialThemeMode="light">
        <I18nProvider initialLanguageMode="zh-CN">
          <StartupScreen state={initializingState} onRetry={noop} />
        </I18nProvider>
      </ThemeProvider>,
    );
    expect(getByText('正在启动')).toBeTruthy();
  });

  it('renders en copy', async () => {
    const { getByText } = await render(
      <ThemeProvider initialThemeMode="light">
        <I18nProvider initialLanguageMode="en">
          <StartupScreen state={initializingState} onRetry={noop} />
        </I18nProvider>
      </ThemeProvider>,
    );
    expect(getByText('Starting up')).toBeTruthy();
  });

  it('FAILED renders the shared "Retry" label in each language', async () => {
    const zhTW = await render(
      <ThemeProvider>
        <I18nProvider initialLanguageMode="zh-TW">
          <StartupScreen state={failedState} onRetry={noop} />
        </I18nProvider>
      </ThemeProvider>,
    );
    expect(zhTW.getByText('重試')).toBeTruthy();

    const en = await render(
      <ThemeProvider>
        <I18nProvider initialLanguageMode="en">
          <StartupScreen state={failedState} onRetry={noop} />
        </I18nProvider>
      </ThemeProvider>,
    );
    expect(en.getByText('Retry')).toBeTruthy();
  });

  it('BLOCKED uses a distinct "Check again" label, never the FAILED "Retry" label', async () => {
    const { getByText, queryByText } = await render(
      <ThemeProvider>
        <I18nProvider initialLanguageMode="en">
          <StartupScreen state={blockedNewerState} onRetry={noop} />
        </I18nProvider>
      </ThemeProvider>,
    );
    expect(getByText('Check again')).toBeTruthy();
    expect(queryByText('Retry')).toBeNull();
  });

  it('BLOCKED newer-database detail message appears for INCOMPATIBLE_NEWER_DATABASE', async () => {
    const { getByText } = await render(
      <ThemeProvider>
        <I18nProvider initialLanguageMode="en">
          <StartupScreen state={blockedNewerState} onRetry={noop} />
        </I18nProvider>
      </ThemeProvider>,
    );
    expect(
      getByText(
        "This data was created by a newer version of the app and can't be safely opened by this version.",
      ),
    ).toBeTruthy();
  });

  it('BLOCKED corrupted-database detail message appears for METADATA_CORRUPTED', async () => {
    const { getByText } = await render(
      <ThemeProvider>
        <I18nProvider initialLanguageMode="en">
          <StartupScreen state={blockedCorruptedState} onRetry={noop} />
        </I18nProvider>
      </ThemeProvider>,
    );
    expect(
      getByText("The local data is in an unexpected state and its integrity can't be confirmed."),
    ).toBeTruthy();
  });
});

describe('StartupScreen — theme', () => {
  it('renders without crashing in light mode', async () => {
    const { getByTestId } = await render(
      <ThemeProvider initialThemeMode="light">
        <I18nProvider initialLanguageMode="en">
          <StartupScreen state={initializingState} onRetry={noop} />
        </I18nProvider>
      </ThemeProvider>,
    );
    expect(getByTestId('startup-screen-initializing')).toBeTruthy();
  });

  it('renders without crashing in dark mode', async () => {
    const { getByTestId } = await render(
      <ThemeProvider initialThemeMode="dark">
        <I18nProvider initialLanguageMode="en">
          <StartupScreen state={initializingState} onRetry={noop} />
        </I18nProvider>
      </ThemeProvider>,
    );
    expect(getByTestId('startup-screen-initializing')).toBeTruthy();
  });

  it('light and dark surface colors differ (never a bare white/undyed screen)', async () => {
    let lightSurface: string | undefined;
    let darkSurface: string | undefined;

    function CaptureLight() {
      const { theme } = useTheme();
      lightSurface = theme.colors.surfacePrimary;
      return null;
    }
    function CaptureDark() {
      const { theme } = useTheme();
      darkSurface = theme.colors.surfacePrimary;
      return null;
    }

    await render(
      <ThemeProvider initialThemeMode="light">
        <CaptureLight />
      </ThemeProvider>,
    );
    await render(
      <ThemeProvider initialThemeMode="dark">
        <CaptureDark />
      </ThemeProvider>,
    );

    expect(lightSurface).toBeTruthy();
    expect(darkSurface).toBeTruthy();
    expect(lightSurface).not.toBe(darkSurface);
  });
});
