export type AppEnvironment = 'development' | 'preview' | 'production';

const VALID_APP_ENVIRONMENTS: readonly AppEnvironment[] = ['development', 'preview', 'production'];

function isAppEnvironment(value: string): value is AppEnvironment {
  return (VALID_APP_ENVIRONMENTS as readonly string[]).includes(value);
}

/**
 * EXPO_PUBLIC_* vars are inlined into the client bundle by Metro, so this must never read
 * anything secret. Missing value falls back by NODE_ENV instead of throwing, so local dev
 * works without a .env file. An explicit but invalid value still throws — that is real
 * misconfiguration, not an absent optional feature flag.
 */
export function resolveAppEnvironment(rawValue: string | undefined): AppEnvironment {
  if (!rawValue) {
    return process.env.NODE_ENV === 'production' ? 'production' : 'development';
  }

  if (!isAppEnvironment(rawValue)) {
    throw new Error(
      `Invalid EXPO_PUBLIC_APP_ENV value "${rawValue}". Expected one of: ${VALID_APP_ENVIRONMENTS.join(', ')}.`,
    );
  }

  return rawValue;
}

export const appEnvironment: AppEnvironment = resolveAppEnvironment(
  process.env.EXPO_PUBLIC_APP_ENV,
);
