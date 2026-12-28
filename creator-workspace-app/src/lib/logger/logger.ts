type LogLevel = 'debug' | 'info' | 'warn' | 'error';

function isDebugEnabled(): boolean {
  return process.env.NODE_ENV !== 'production';
}

function emit(level: LogLevel, message: string, ...args: unknown[]): void {
  if (level === 'debug' && !isDebugEnabled()) return;
  console[level](message, ...args);
}

/**
 * Minimal local logging abstraction. It only wraps console — it never uploads data,
 * never talks to a monitoring service, and never persists anything. `debug` is dropped
 * outside development; `info`/`warn`/`error` always emit.
 */
export const logger = {
  debug: (message: string, ...args: unknown[]) => emit('debug', message, ...args),
  info: (message: string, ...args: unknown[]) => emit('info', message, ...args),
  warn: (message: string, ...args: unknown[]) => emit('warn', message, ...args),
  error: (message: string, ...args: unknown[]) => emit('error', message, ...args),
};
