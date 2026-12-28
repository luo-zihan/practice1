import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { logger } from '@/lib/logger/logger';

describe('logger', () => {
  const originalNodeEnv = process.env.NODE_ENV;

  beforeEach(() => {
    vi.spyOn(console, 'debug').mockImplementation(() => {});
    vi.spyOn(console, 'info').mockImplementation(() => {});
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  afterEach(() => {
    vi.restoreAllMocks();
    process.env.NODE_ENV = originalNodeEnv;
  });

  it('emits debug outside production', () => {
    process.env.NODE_ENV = 'development';
    logger.debug('hello');
    expect(console.debug).toHaveBeenCalledWith('hello');
  });

  it('drops debug in production', () => {
    process.env.NODE_ENV = 'production';
    logger.debug('hello');
    expect(console.debug).not.toHaveBeenCalled();
  });

  it('always emits warn and error, even in production', () => {
    process.env.NODE_ENV = 'production';
    logger.warn('careful');
    logger.error('broken');
    expect(console.warn).toHaveBeenCalledWith('careful');
    expect(console.error).toHaveBeenCalledWith('broken');
  });
});
