import { act, fireEvent, render } from '@testing-library/react-native';
import { Text } from 'react-native';
import { createApplicationServices } from '@/application/createApplicationServices';
import type { ApplicationServices } from '@/application/createApplicationServices';
import type { UnitOfWork } from '@/application/transaction/UnitOfWork';
import { DatabaseError } from '@/database/errors';
import type { DatabaseInitResult } from '@/database/lifecycle';
import { createFakeRepositories } from '@/domain/repositories/testing/createFakeRepositories';
import { FakeDatabaseMetadataRepository } from '@/domain/repositories/testing/FakeDatabaseMetadataRepository';
import { I18nProvider } from '@/i18n/I18nProvider';
import {
  AppInitializationProvider,
  useAppInitialization,
} from '@/providers/AppInitializationProvider';
import type { StartupInitializer } from '@/providers/startup/startupInitializer';
import { ThemeProvider } from '@/theme/ThemeProvider';
import { useTheme } from '@/theme/useTheme';

const fakeUnitOfWork: UnitOfWork = {
  run: (work) => work({ repositories: createFakeRepositories() }),
};

function fakeApplicationServices(): ApplicationServices {
  return createApplicationServices({
    repositories: { databaseMetadata: new FakeDatabaseMetadataRepository() },
    unitOfWork: fakeUnitOfWork,
  });
}

function makeInitializer(overrides: Partial<StartupInitializer> = {}): StartupInitializer {
  return {
    initializeDatabase: jest
      .fn<Promise<DatabaseInitResult>, []>()
      .mockResolvedValue({ state: 'READY' }),
    verifyApplicationComposable: jest.fn(),
    resetForRetry: jest.fn(),
    ...overrides,
  };
}

function Harness({
  initializer,
  content = <Text>APP-CONTENT</Text>,
}: {
  initializer: StartupInitializer;
  content?: React.ReactNode;
}) {
  return (
    <ThemeProvider initialThemeMode="light">
      <I18nProvider initialLanguageMode="zh-TW">
        <AppInitializationProvider
          initializer={initializer}
          createApplicationServices={fakeApplicationServices}
        >
          {content}
        </AppInitializationProvider>
      </I18nProvider>
    </ThemeProvider>
  );
}

describe('AppInitializationProvider — happy path', () => {
  it('reaches READY and renders children once initialization + composition succeed', async () => {
    const initializer = makeInitializer();
    const { findByText, queryByTestId } = await render(<Harness initializer={initializer} />);

    expect(await findByText('APP-CONTENT')).toBeTruthy();
    expect(queryByTestId('startup-screen-initializing')).toBeNull();
    expect(initializer.initializeDatabase).toHaveBeenCalledTimes(1);
    expect(initializer.verifyApplicationComposable).toHaveBeenCalledTimes(1);
  });
});

describe('AppInitializationProvider — FAILED', () => {
  it('renders the FAILED startup screen with a Retry button on a retryable database error', async () => {
    const initializer = makeInitializer({
      initializeDatabase: jest
        .fn<Promise<DatabaseInitResult>, []>()
        .mockResolvedValue({ state: 'FAILED', error: new DatabaseError('OPEN_FAILED', 'x') }),
    });
    const { findByTestId, getByText } = await render(<Harness initializer={initializer} />);

    expect(await findByTestId('startup-screen-failed')).toBeTruthy();
    expect(getByText('重試')).toBeTruthy();
  });

  it('retry re-runs initialization and reaches READY on success, clearing the old error', async () => {
    const initializeDatabase = jest
      .fn<Promise<DatabaseInitResult>, []>()
      .mockResolvedValueOnce({ state: 'FAILED', error: new DatabaseError('OPEN_FAILED', 'x') })
      .mockResolvedValueOnce({ state: 'READY' });
    const initializer = makeInitializer({ initializeDatabase });

    const { findByTestId, findByText, getByText, queryByTestId } = await render(
      <Harness initializer={initializer} />,
    );
    expect(await findByTestId('startup-screen-failed')).toBeTruthy();

    await act(async () => {
      fireEvent.press(getByText('重試'));
    });

    expect(await findByText('APP-CONTENT')).toBeTruthy();
    expect(queryByTestId('startup-screen-failed')).toBeNull();
    expect(initializeDatabase).toHaveBeenCalledTimes(2);
    expect(initializer.resetForRetry).toHaveBeenCalledTimes(1);
  });

  it('retry that fails again shows a fresh FAILED state, not a stale one', async () => {
    const initializeDatabase = jest
      .fn<Promise<DatabaseInitResult>, []>()
      .mockResolvedValueOnce({ state: 'FAILED', error: new DatabaseError('OPEN_FAILED', 'first') })
      .mockResolvedValueOnce({
        state: 'FAILED',
        error: new DatabaseError('MIGRATION_FAILED', 'second'),
      });
    const initializer = makeInitializer({ initializeDatabase });

    const { findByTestId, getByText } = await render(<Harness initializer={initializer} />);
    expect(await findByTestId('startup-screen-failed')).toBeTruthy();

    await act(async () => {
      fireEvent.press(getByText('重試'));
    });

    expect(await findByTestId('startup-screen-failed')).toBeTruthy();
    expect(initializeDatabase).toHaveBeenCalledTimes(2);
  });

  it('an application composition failure after a healthy database also produces a retryable FAILED state', async () => {
    const initializer = makeInitializer({
      verifyApplicationComposable: jest.fn(() => {
        throw new Error('construction bug');
      }),
    });
    const { findByTestId } = await render(<Harness initializer={initializer} />);
    expect(await findByTestId('startup-screen-failed')).toBeTruthy();
  });
});

describe('AppInitializationProvider — BLOCKED', () => {
  it('an incompatible newer database renders BLOCKED with "Check again", not "Retry"', async () => {
    const initializer = makeInitializer({
      initializeDatabase: jest.fn<Promise<DatabaseInitResult>, []>().mockResolvedValue({
        state: 'FAILED',
        error: new DatabaseError('INCOMPATIBLE_DATABASE', 'ahead'),
        compatibility: { kind: 'INCOMPATIBLE_NEWER_DATABASE', reason: 'ahead' },
      }),
    });
    const { findByTestId, getByText, queryByText } = await render(
      <Harness initializer={initializer} />,
    );

    expect(await findByTestId('startup-screen-blocked')).toBeTruthy();
    expect(getByText('重新檢查')).toBeTruthy();
    expect(queryByText('重試')).toBeNull();
  });

  it('corrupted metadata renders BLOCKED with a corrupted-database detail message', async () => {
    const initializer = makeInitializer({
      initializeDatabase: jest.fn<Promise<DatabaseInitResult>, []>().mockResolvedValue({
        state: 'FAILED',
        error: new DatabaseError('METADATA_CORRUPTED', 'missing row'),
      }),
    });
    const { findByTestId, getByText } = await render(<Harness initializer={initializer} />);

    expect(await findByTestId('startup-screen-blocked')).toBeTruthy();
    expect(getByText('本機資料狀態異常，無法確認資料完整性。')).toBeTruthy();
  });

  it('BLOCKED never shows the destructive "reset database" option', async () => {
    const initializer = makeInitializer({
      initializeDatabase: jest.fn<Promise<DatabaseInitResult>, []>().mockResolvedValue({
        state: 'FAILED',
        error: new DatabaseError('INCOMPATIBLE_DATABASE', 'ahead'),
        compatibility: { kind: 'INCOMPATIBLE_NEWER_DATABASE', reason: 'ahead' },
      }),
    });
    const { findByTestId, queryByText } = await render(<Harness initializer={initializer} />);
    expect(await findByTestId('startup-screen-blocked')).toBeTruthy();
    expect(queryByText(/reset/i)).toBeNull();
    expect(queryByText(/重設/)).toBeNull();
  });
});

describe('AppInitializationProvider — idempotency & concurrency', () => {
  it('calls initializeDatabase exactly once for a single successful startup', async () => {
    const initializer = makeInitializer();
    await render(<Harness initializer={initializer} />);
    expect(initializer.initializeDatabase).toHaveBeenCalledTimes(1);
  });

  it('does not call initializeDatabase again once READY, even after an unrelated re-render', async () => {
    const initializer = makeInitializer();
    const { rerender, findByText } = await render(<Harness initializer={initializer} />);
    expect(await findByText('APP-CONTENT')).toBeTruthy();

    await act(async () => {
      rerender(<Harness initializer={initializer} content={<Text>APP-CONTENT</Text>} />);
    });

    expect(initializer.initializeDatabase).toHaveBeenCalledTimes(1);
  });

  it('pressing retry twice while the first retry is still in flight only triggers one additional initialization', async () => {
    let resolvePending: ((result: DatabaseInitResult) => void) | null = null;
    const initializeDatabase = jest
      .fn<Promise<DatabaseInitResult>, []>()
      .mockResolvedValueOnce({ state: 'FAILED', error: new DatabaseError('OPEN_FAILED', 'x') })
      .mockImplementationOnce(
        () =>
          new Promise<DatabaseInitResult>((resolve) => {
            resolvePending = resolve;
          }),
      );
    const initializer = makeInitializer({ initializeDatabase });

    const { findByTestId, getByText } = await render(<Harness initializer={initializer} />);
    expect(await findByTestId('startup-screen-failed')).toBeTruthy();

    await act(async () => {
      fireEvent.press(getByText('重試'));
      fireEvent.press(getByText('重試'));
    });

    expect(initializeDatabase).toHaveBeenCalledTimes(2);

    await act(async () => {
      resolvePending?.({ state: 'READY' });
    });
  });
});

describe('AppInitializationProvider — Theme / language independence', () => {
  function ThemeAndLanguageSwitcher({ initializer }: { initializer: StartupInitializer }) {
    return (
      <ThemeProvider initialThemeMode="light">
        <I18nProvider initialLanguageMode="zh-TW">
          <AppInitializationProvider
            initializer={initializer}
            createApplicationServices={fakeApplicationServices}
          >
            <SwitcherProbe />
          </AppInitializationProvider>
        </I18nProvider>
      </ThemeProvider>
    );
  }

  function SwitcherProbe() {
    const { setThemeMode } = useTheme();
    return (
      <Text testID="switch-theme" onPress={() => setThemeMode('dark')}>
        APP-CONTENT
      </Text>
    );
  }

  it('switching theme after READY does not re-run initializeDatabase', async () => {
    const initializer = makeInitializer();
    const { findByText, getByTestId } = await render(
      <ThemeAndLanguageSwitcher initializer={initializer} />,
    );
    expect(await findByText('APP-CONTENT')).toBeTruthy();

    await act(async () => {
      fireEvent.press(getByTestId('switch-theme'));
    });

    expect(initializer.initializeDatabase).toHaveBeenCalledTimes(1);
  });
});

describe('AppInitializationProvider — root navigation gate', () => {
  it('does not render children while INITIALIZING', async () => {
    let resolveInit: ((result: DatabaseInitResult) => void) | null = null;
    const initializer = makeInitializer({
      initializeDatabase: jest.fn(
        () =>
          new Promise<DatabaseInitResult>((resolve) => {
            resolveInit = resolve;
          }),
      ),
    });
    const { findByTestId, queryByText } = await render(<Harness initializer={initializer} />);

    expect(await findByTestId('startup-screen-initializing')).toBeTruthy();
    expect(queryByText('APP-CONTENT')).toBeNull();

    await act(async () => {
      resolveInit?.({ state: 'READY' });
    });
  });

  it('does not render children while FAILED', async () => {
    const initializer = makeInitializer({
      initializeDatabase: jest
        .fn<Promise<DatabaseInitResult>, []>()
        .mockResolvedValue({ state: 'FAILED', error: new DatabaseError('OPEN_FAILED', 'x') }),
    });
    const { findByTestId, queryByText } = await render(<Harness initializer={initializer} />);
    expect(await findByTestId('startup-screen-failed')).toBeTruthy();
    expect(queryByText('APP-CONTENT')).toBeNull();
  });

  it('does not render children while BLOCKED', async () => {
    const initializer = makeInitializer({
      initializeDatabase: jest.fn<Promise<DatabaseInitResult>, []>().mockResolvedValue({
        state: 'FAILED',
        error: new DatabaseError('METADATA_CORRUPTED', 'x'),
      }),
    });
    const { findByTestId, queryByText } = await render(<Harness initializer={initializer} />);
    expect(await findByTestId('startup-screen-blocked')).toBeTruthy();
    expect(queryByText('APP-CONTENT')).toBeNull();
  });

  it('renders children once READY', async () => {
    const initializer = makeInitializer();
    const { findByText, queryByTestId } = await render(<Harness initializer={initializer} />);
    expect(await findByText('APP-CONTENT')).toBeTruthy();
    expect(queryByTestId('startup-screen-initializing')).toBeNull();
    expect(queryByTestId('startup-screen-failed')).toBeNull();
    expect(queryByTestId('startup-screen-blocked')).toBeNull();
  });
});

describe('useAppInitialization', () => {
  it('throws a clear error when used outside an AppInitializationProvider', async () => {
    function Broken() {
      useAppInitialization();
      return null;
    }
    const consoleError = jest.spyOn(console, 'error').mockImplementation(() => {});
    await expect(render(<Broken />)).rejects.toThrow(
      /useAppInitialization\(\) must be used within an <AppInitializationProvider>/,
    );
    consoleError.mockRestore();
  });
});
