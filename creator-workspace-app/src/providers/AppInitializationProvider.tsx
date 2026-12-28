import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import type { ApplicationServices } from '@/application/createApplicationServices';
import { logger } from '@/lib/logger/logger';
import { ApplicationProvider } from './ApplicationProvider';
import { StartupScreen } from './StartupScreen';
import {
  applicationCompositionFailure,
  mapDatabaseResultToStartupState,
  unknownStartupFailure,
  type StartupState,
} from './startup/startupState';
import { defaultStartupInitializer, type StartupInitializer } from './startup/startupInitializer';

interface AppInitializationContextValue {
  readonly state: StartupState;
  readonly retry: () => void;
}

const AppInitializationContext = createContext<AppInitializationContextValue | null>(null);

interface AppInitializationProviderProps {
  children: ReactNode;
  /** Test-only DI seam (see src/providers/README.md "Startup Test Injection"). Defaults to real database + application composition — never a stray `if (__DEV__ && failStartup)` flag in production source. */
  initializer?: StartupInitializer;
  /** Test-only DI seam, passed straight through to the ApplicationProvider this renders once READY — see ApplicationProvider's `createServices` prop. */
  createApplicationServices?: () => ApplicationServices;
}

function describeState(state: StartupState): string {
  if (state.status === 'FAILED') return `FAILED:${state.error.code}`;
  if (state.status === 'BLOCKED') return `BLOCKED:${state.reason.code}`;
  return state.status;
}

/**
 * Root startup gate (see ARCHITECTURE.md "App Initialization & Composition Root"). Owns the
 * `StartupState` state machine only — never the constructed `ApplicationServices` instance (see
 * ApplicationProvider, which is the only thing this renders once READY). Renders `StartupScreen`
 * for every non-READY status so the Router/Stack passed as `children` never mounts before
 * dependencies are actually available — Feature screens never need to check readiness
 * themselves.
 */
export function AppInitializationProvider({
  children,
  initializer = defaultStartupInitializer,
  createApplicationServices,
}: AppInitializationProviderProps) {
  const [state, setState] = useState<StartupState>({ status: 'UNINITIALIZED' });
  const startedRef = useRef(false);
  const runInFlightRef = useRef(false);

  const run = useCallback(
    async (isRetry: boolean) => {
      if (runInFlightRef.current) return;
      runInFlightRef.current = true;
      setState({ status: 'INITIALIZING' });
      logger.debug(isRetry ? 'Startup retry started' : 'Startup begin');

      try {
        if (isRetry) {
          initializer.resetForRetry();
        }

        const dbResult = await initializer.initializeDatabase();
        if (dbResult.state !== 'READY') {
          const nextState = mapDatabaseResultToStartupState(dbResult);
          logger.error('Startup did not reach READY', describeState(nextState));
          setState(nextState);
          return;
        }
        logger.debug('Database initialized');

        try {
          initializer.verifyApplicationComposable();
        } catch (cause) {
          const nextState = applicationCompositionFailure(cause);
          logger.error('Startup did not reach READY', describeState(nextState));
          setState(nextState);
          return;
        }
        logger.debug('Application composed');

        const readyState = mapDatabaseResultToStartupState(dbResult);
        setState(readyState);
        logger.debug('Startup ready');
      } catch (cause) {
        const nextState = unknownStartupFailure(cause);
        logger.error('Startup did not reach READY', describeState(nextState));
        setState(nextState);
      } finally {
        runInFlightRef.current = false;
        if (isRetry) logger.debug('Startup retry completed');
      }
    },
    [initializer],
  );

  useEffect(() => {
    if (startedRef.current) return;
    startedRef.current = true;
    void run(false);
  }, [run]);

  const retry = useCallback(() => {
    void run(true);
  }, [run]);

  if (state.status === 'READY') {
    return (
      <AppInitializationContext.Provider value={{ state, retry }}>
        <ApplicationProvider
          {...(createApplicationServices ? { createServices: createApplicationServices } : {})}
        >
          {children}
        </ApplicationProvider>
      </AppInitializationContext.Provider>
    );
  }

  return (
    <AppInitializationContext.Provider value={{ state, retry }}>
      <StartupScreen state={state} onRetry={retry} />
    </AppInitializationContext.Provider>
  );
}

/** Throws outside an <AppInitializationProvider> — every screen mounted under the root gate always has one, so this is a programmer error. */
export function useAppInitialization(): AppInitializationContextValue {
  const context = useContext(AppInitializationContext);
  if (!context) {
    throw new Error('useAppInitialization() must be used within an <AppInitializationProvider>.');
  }
  return context;
}
