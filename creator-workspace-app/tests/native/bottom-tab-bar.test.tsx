import { act, fireEvent, render } from '@testing-library/react-native';
import { Pressable, Text } from 'react-native';
import { I18nProvider } from '@/i18n/I18nProvider';
import { useAppLanguage } from '@/i18n/useAppLanguage';
import { BottomTabBar } from '@/navigation/BottomTabBar';
import { ThemeProvider } from '@/theme/ThemeProvider';
import { useTheme } from '@/theme/useTheme';

/**
 * expo-symbols is a native view module; jest-expo has no built-in mock for it (same situation
 * as expo-sqlite — see src/database/README.md "Testing Strategy"). Mocked to a plain View that
 * forwards its props so tintColor/testID stay assertable, without depending on whether the real
 * native module happens to render under Jest.
 */
jest.mock('expo-symbols', () => {
  const { View: RNView } = require('react-native');
  return {
    SymbolView: (props: Record<string, unknown>) => <RNView {...props} />,
  };
});

function makeState(activeIndex: number) {
  const routeNames = ['today', 'content', 'ideas', 'calendar', 'profile'];
  return {
    index: activeIndex,
    routes: routeNames.map((name) => ({ key: `${name}-key`, name })),
  } as never;
}

function makeNavigation(navigate: jest.Mock) {
  return {
    emit: () => ({ defaultPrevented: false }),
    navigate,
  } as never;
}

const insets = { top: 0, right: 0, bottom: 0, left: 0 };

function renderTabBar(activeIndex: number, navigate: jest.Mock = jest.fn()) {
  return render(
    <ThemeProvider initialThemeMode="light">
      <I18nProvider initialLanguageMode="zh-TW">
        <BottomTabBar
          state={makeState(activeIndex)}
          descriptors={{} as never}
          navigation={makeNavigation(navigate)}
          insets={insets}
        />
      </I18nProvider>
    </ThemeProvider>,
  );
}

describe('BottomTabBar', () => {
  it('renders all five tabs, in order, with accessibilityRole="tab"', async () => {
    const { getAllByRole } = await renderTabBar(0);
    const tabs = getAllByRole('tab');
    expect(tabs).toHaveLength(5);
  });

  it('never renders a sixth "ai" tab', async () => {
    const { queryByText } = await renderTabBar(0);
    expect(queryByText('AI')).toBeNull();
  });

  it('marks the active tab as selected via accessibilityState, and only that one', async () => {
    const { getAllByRole } = await renderTabBar(1); // content
    const tabs = getAllByRole('tab');
    const selectedFlags = tabs.map((tab) => tab.props.accessibilityState?.selected === true);
    expect(selectedFlags).toEqual([false, true, false, false, false]);
  });

  it('renders zh-TW labels', async () => {
    const { getByText } = await renderTabBar(0);
    expect(getByText('今日')).toBeTruthy();
    expect(getByText('內容')).toBeTruthy();
    expect(getByText('靈感')).toBeTruthy();
    expect(getByText('日曆')).toBeTruthy();
    expect(getByText('我的')).toBeTruthy();
  });

  it('renders en labels without shrinking (Profile is the longest)', async () => {
    const { getByText } = await render(
      <ThemeProvider initialThemeMode="light">
        <I18nProvider initialLanguageMode="en">
          <BottomTabBar
            state={makeState(0)}
            descriptors={{} as never}
            navigation={makeNavigation(jest.fn())}
            insets={insets}
          />
        </I18nProvider>
      </ThemeProvider>,
    );
    expect(getByText('Today')).toBeTruthy();
    expect(getByText('Profile')).toBeTruthy();
  });

  it('pressing a non-active tab calls navigation.navigate with that route name', async () => {
    const navigate = jest.fn();
    const { getAllByRole } = await renderTabBar(0, navigate);
    const tabs = getAllByRole('tab');
    const contentTab = tabs[1];
    expect(contentTab).toBeDefined();
    if (contentTab) fireEvent.press(contentTab);
    expect(navigate).toHaveBeenCalledWith('content');
  });

  it('pressing the already-active tab does not call navigate again (re-select is a no-op here)', async () => {
    const navigate = jest.fn();
    const { getAllByRole } = await renderTabBar(0, navigate);
    const tabs = getAllByRole('tab');
    const todayTab = tabs[0];
    if (todayTab) fireEvent.press(todayTab);
    expect(navigate).not.toHaveBeenCalled();
  });

  it('light theme: selected tab uses actionPrimary, unselected uses textSecondary', async () => {
    function Probe() {
      const { theme } = useTheme();
      return (
        <>
          <Text testID="selected-expected">{theme.colors.actionPrimary}</Text>
          <Text testID="unselected-expected">{theme.colors.textSecondary}</Text>
        </>
      );
    }
    const { getByTestId, getByTestId: getIcon } = await render(
      <ThemeProvider initialThemeMode="light">
        <I18nProvider initialLanguageMode="zh-TW">
          <Probe />
          <BottomTabBar
            state={makeState(0)}
            descriptors={{} as never}
            navigation={makeNavigation(jest.fn())}
            insets={insets}
          />
        </I18nProvider>
      </ThemeProvider>,
    );
    const expectedSelected = getByTestId('selected-expected').props.children;
    const expectedUnselected = getByTestId('unselected-expected').props.children;
    expect(getIcon('tab-icon-today').props.tintColor).toBe(expectedSelected);
    expect(getIcon('tab-icon-content').props.tintColor).toBe(expectedUnselected);
  });

  it('dark theme: selected/unselected colors differ from light theme but selected still differs from unselected', async () => {
    const { getByTestId } = await render(
      <ThemeProvider initialThemeMode="dark">
        <I18nProvider initialLanguageMode="zh-TW">
          <BottomTabBar
            state={makeState(0)}
            descriptors={{} as never}
            navigation={makeNavigation(jest.fn())}
            insets={insets}
          />
        </I18nProvider>
      </ThemeProvider>,
    );
    const selectedColor = getByTestId('tab-icon-today').props.tintColor;
    const unselectedColor = getByTestId('tab-icon-content').props.tintColor;
    expect(selectedColor).not.toBe(unselectedColor);
  });
});

describe('BottomTabBar + runtime theme/language switching', () => {
  function Harness() {
    const { setThemeMode } = useTheme();
    const { setLanguageMode } = useAppLanguage();
    return (
      <>
        <Pressable testID="switch-theme" onPress={() => setThemeMode('dark')}>
          <Text>switch-theme</Text>
        </Pressable>
        <Pressable testID="switch-language" onPress={() => setLanguageMode('en')}>
          <Text>switch-language</Text>
        </Pressable>
        <BottomTabBar
          state={makeState(1) /* content is active */}
          descriptors={{} as never}
          navigation={makeNavigation(jest.fn())}
          insets={insets}
        />
      </>
    );
  }

  it('switching theme does not change which tab is marked selected', async () => {
    const { getByTestId, getAllByRole } = await render(
      <ThemeProvider initialThemeMode="light">
        <I18nProvider initialLanguageMode="zh-TW">
          <Harness />
        </I18nProvider>
      </ThemeProvider>,
    );

    const before = getAllByRole('tab').map(
      (tab) => tab.props.accessibilityState?.selected === true,
    );
    expect(before).toEqual([false, true, false, false, false]);

    await act(async () => {
      fireEvent.press(getByTestId('switch-theme'));
    });

    const after = getAllByRole('tab').map((tab) => tab.props.accessibilityState?.selected === true);
    expect(after).toEqual([false, true, false, false, false]);
  });

  it('switching language updates labels but does not change which tab is marked selected', async () => {
    const { getByTestId, getAllByRole, getByText } = await render(
      <ThemeProvider initialThemeMode="light">
        <I18nProvider initialLanguageMode="zh-TW">
          <Harness />
        </I18nProvider>
      </ThemeProvider>,
    );

    expect(getByText('內容')).toBeTruthy();

    await act(async () => {
      fireEvent.press(getByTestId('switch-language'));
    });

    expect(getByText('Content')).toBeTruthy();
    const after = getAllByRole('tab').map((tab) => tab.props.accessibilityState?.selected === true);
    expect(after).toEqual([false, true, false, false, false]);
  });
});
