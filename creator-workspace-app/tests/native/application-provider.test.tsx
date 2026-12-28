import { useState } from 'react';
import { act, fireEvent, render } from '@testing-library/react-native';
import { Pressable, Text } from 'react-native';
import { createApplicationServices } from '@/application/createApplicationServices';
import type { ApplicationServices } from '@/application/createApplicationServices';
import type { UnitOfWork } from '@/application/transaction/UnitOfWork';
import { createFakeRepositories } from '@/domain/repositories/testing/createFakeRepositories';
import { FakeDatabaseMetadataRepository } from '@/domain/repositories/testing/FakeDatabaseMetadataRepository';
import { ApplicationProvider, useApplication } from '@/providers/ApplicationProvider';
import { ThemeProvider } from '@/theme/ThemeProvider';
import { useTheme } from '@/theme/useTheme';

const fakeUnitOfWork: UnitOfWork = {
  run: (work) => work({ repositories: createFakeRepositories() }),
};

function makeCreateServices() {
  return jest.fn<ApplicationServices, []>(() =>
    createApplicationServices({
      repositories: { databaseMetadata: new FakeDatabaseMetadataRepository() },
      unitOfWork: fakeUnitOfWork,
    }),
  );
}

function Consumer({
  testID,
  onServices,
}: {
  testID: string;
  onServices?: (s: ApplicationServices) => void;
}) {
  const services = useApplication();
  onServices?.(services);
  return <Text testID={testID}>{testID}</Text>;
}

describe('ApplicationProvider / useApplication', () => {
  it('constructs the application instance exactly once', async () => {
    const createServices = makeCreateServices();
    await render(
      <ApplicationProvider createServices={createServices}>
        <Consumer testID="a" />
        <Consumer testID="b" />
      </ApplicationProvider>,
    );
    expect(createServices).toHaveBeenCalledTimes(1);
  });

  it('gives every consumer under it the same instance', async () => {
    const createServices = makeCreateServices();
    const seen: ApplicationServices[] = [];
    await render(
      <ApplicationProvider createServices={createServices}>
        <Consumer testID="a" onServices={(s) => seen.push(s)} />
        <Consumer testID="b" onServices={(s) => seen.push(s)} />
      </ApplicationProvider>,
    );
    expect(seen).toHaveLength(2);
    expect(seen[0]).toBe(seen[1]);
  });

  it('stays the same instance across a simulated tab switch (conditional child mount/unmount)', async () => {
    const createServices = makeCreateServices();
    const seen: ApplicationServices[] = [];

    function TabSwitcher() {
      const [activeTab, setActiveTab] = useState<'today' | 'content'>('today');
      return (
        <>
          <Pressable testID="switch-tab" onPress={() => setActiveTab('content')}>
            <Text>switch</Text>
          </Pressable>
          {activeTab === 'today' ? (
            <Consumer testID="today" onServices={(s) => seen.push(s)} />
          ) : (
            <Consumer testID="content" onServices={(s) => seen.push(s)} />
          )}
        </>
      );
    }

    const { getByTestId } = await render(
      <ApplicationProvider createServices={createServices}>
        <TabSwitcher />
      </ApplicationProvider>,
    );

    await act(async () => {
      fireEvent.press(getByTestId('switch-tab'));
    });

    expect(createServices).toHaveBeenCalledTimes(1);
    expect(seen).toHaveLength(2);
    expect(seen[0]).toBe(seen[1]);
  });

  it('stays the same instance across a theme change', async () => {
    const createServices = makeCreateServices();
    const seen: ApplicationServices[] = [];

    function ThemeSwitchingConsumer() {
      const { setThemeMode } = useTheme();
      const services = useApplication();
      seen.push(services);
      return (
        <Pressable testID="switch-theme" onPress={() => setThemeMode('dark')}>
          <Text>switch</Text>
        </Pressable>
      );
    }

    const { getByTestId } = await render(
      <ThemeProvider initialThemeMode="light">
        <ApplicationProvider createServices={createServices}>
          <ThemeSwitchingConsumer />
        </ApplicationProvider>
      </ThemeProvider>,
    );

    await act(async () => {
      fireEvent.press(getByTestId('switch-theme'));
    });

    expect(createServices).toHaveBeenCalledTimes(1);
    expect(new Set(seen).size).toBe(1);
  });

  it('useApplication() throws a clear error when used outside an ApplicationProvider', async () => {
    function Broken() {
      useApplication();
      return null;
    }
    const consoleError = jest.spyOn(console, 'error').mockImplementation(() => {});
    await expect(render(<Broken />)).rejects.toThrow(
      /useApplication\(\) must be used within an <ApplicationProvider>/,
    );
    consoleError.mockRestore();
  });
});
