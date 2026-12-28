import { createContext, useContext, useMemo, type ReactNode } from 'react';
import { createApplication } from '@/application/createApplication';
import type { ApplicationServices } from '@/application/createApplicationServices';
import { getDatabase, getDrizzleClient } from '@/database';

const ApplicationContext = createContext<ApplicationServices | null>(null);

function defaultCreateServices(): ApplicationServices {
  const sqliteClient = getDatabase();
  const drizzleClient = getDrizzleClient(sqliteClient);
  return createApplication(drizzleClient, sqliteClient);
}

interface ApplicationProviderProps {
  children: ReactNode;
  /** Test-only DI seam — bypasses real SQLite composition. Defaults to the real composition root (createApplication()). */
  createServices?: () => ApplicationServices;
}

/**
 * Provides the P4.9 `createApplication()` composition to Feature code. Only ever mounted by
 * `AppInitializationProvider` after startup reaches READY (see src/providers/README.md) — it
 * never has to handle a "not ready yet" case itself, and never exposes the raw
 * `SQLiteDatabase`/Drizzle client to callers, only the assembled `ApplicationServices`.
 *
 * The instance is built once via `useMemo` keyed on a stable `createServices` reference (the
 * default is a module-level function, so it never changes across renders) and lives for as long
 * as this component stays mounted — which is the whole app runtime once READY, since Theme/
 * language changes and tab navigation never unmount it.
 */
export function ApplicationProvider({
  children,
  createServices = defaultCreateServices,
}: ApplicationProviderProps) {
  const services = useMemo(() => createServices(), [createServices]);

  return <ApplicationContext.Provider value={services}>{children}</ApplicationContext.Provider>;
}

/** Throws outside an <ApplicationProvider> (or if called before startup reached READY) — the root navigation gate guarantees real Screens only mount after READY, so this is a programmer error, not a state Feature code should branch on. */
export function useApplication(): ApplicationServices {
  const services = useContext(ApplicationContext);
  if (!services) {
    throw new Error(
      'useApplication() must be used within an <ApplicationProvider>, after app startup has reached READY.',
    );
  }
  return services;
}
