import { act, fireEvent, render } from '@testing-library/react-native';
import { Appearance, Text } from 'react-native';
import { ThemeProvider } from '@/theme/ThemeProvider';
import { useTheme } from '@/theme/useTheme';

type ChangeListener = Parameters<typeof Appearance.addChangeListener>[0];

function ResolvedModeConsumer() {
  const { resolvedMode } = useTheme();
  return <Text>{resolvedMode}</Text>;
}

function ModeSwitcher() {
  const { themeMode, resolvedMode, setThemeMode } = useTheme();
  return (
    <>
      <Text testID="mode">{themeMode}</Text>
      <Text testID="resolved">{resolvedMode}</Text>
      <Text testID="switch-to-dark" onPress={() => setThemeMode('dark')}>
        switch
      </Text>
    </>
  );
}

describe('ThemeProvider / useTheme', () => {
  let changeListener: ChangeListener | undefined;

  beforeEach(() => {
    changeListener = undefined;
    jest.spyOn(Appearance, 'getColorScheme').mockReturnValue('light');
    jest.spyOn(Appearance, 'addChangeListener').mockImplementation((listener) => {
      changeListener = listener;
      return { remove: jest.fn() };
    });
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('1. default system mode resolves using the current system color scheme', async () => {
    const { getByText } = await render(
      <ThemeProvider>
        <ResolvedModeConsumer />
      </ThemeProvider>,
    );
    expect(getByText('light')).toBeTruthy();
  });

  it('1b. system mode falls back to light when the system scheme is null', async () => {
    (Appearance.getColorScheme as jest.Mock).mockReturnValue(null);
    const { getByText } = await render(
      <ThemeProvider>
        <ResolvedModeConsumer />
      </ThemeProvider>,
    );
    expect(getByText('light')).toBeTruthy();
  });

  it('2. forced light mode resolves to light even when system is dark', async () => {
    (Appearance.getColorScheme as jest.Mock).mockReturnValue('dark');
    const { getByText } = await render(
      <ThemeProvider initialThemeMode="light">
        <ResolvedModeConsumer />
      </ThemeProvider>,
    );
    expect(getByText('light')).toBeTruthy();
  });

  it('3. forced dark mode resolves to dark even when system is light', async () => {
    const { getByText } = await render(
      <ThemeProvider initialThemeMode="dark">
        <ResolvedModeConsumer />
      </ThemeProvider>,
    );
    expect(getByText('dark')).toBeTruthy();
  });

  it('4. system mode updates resolvedMode when the system scheme changes', async () => {
    const { getByText } = await render(
      <ThemeProvider initialThemeMode="system">
        <ResolvedModeConsumer />
      </ThemeProvider>,
    );
    expect(getByText('light')).toBeTruthy();

    await act(async () => {
      changeListener?.({ colorScheme: 'dark' });
    });

    expect(getByText('dark')).toBeTruthy();
  });

  it('5. forced light mode ignores system scheme changes', async () => {
    const { getByText, queryByText } = await render(
      <ThemeProvider initialThemeMode="light">
        <ResolvedModeConsumer />
      </ThemeProvider>,
    );

    await act(async () => {
      changeListener?.({ colorScheme: 'dark' });
    });

    expect(getByText('light')).toBeTruthy();
    expect(queryByText('dark')).toBeNull();
  });

  it('6. forced dark mode ignores system scheme changes', async () => {
    const { getByText, queryByText } = await render(
      <ThemeProvider initialThemeMode="dark">
        <ResolvedModeConsumer />
      </ThemeProvider>,
    );

    await act(async () => {
      changeListener?.({ colorScheme: 'light' });
    });

    expect(getByText('dark')).toBeTruthy();
    expect(queryByText('light')).toBeNull();
  });

  it('7. useTheme throws a clear error when used outside a ThemeProvider', async () => {
    function Broken() {
      useTheme();
      return null;
    }
    const consoleError = jest.spyOn(console, 'error').mockImplementation(() => {});
    await expect(render(<Broken />)).rejects.toThrow(
      /useTheme\(\) must be used within a <ThemeProvider>/,
    );
    consoleError.mockRestore();
  });

  it('setThemeMode switches themeMode and resolvedMode at runtime', async () => {
    const { getByTestId } = await render(
      <ThemeProvider initialThemeMode="system">
        <ModeSwitcher />
      </ThemeProvider>,
    );

    expect(getByTestId('mode').props.children).toBe('system');
    expect(getByTestId('resolved').props.children).toBe('light');

    await act(async () => {
      fireEvent.press(getByTestId('switch-to-dark'));
    });

    expect(getByTestId('mode').props.children).toBe('dark');
    expect(getByTestId('resolved').props.children).toBe('dark');
  });
});
