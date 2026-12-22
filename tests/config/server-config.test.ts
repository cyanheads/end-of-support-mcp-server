/**
 * @fileoverview Tests for the server's own environment variable.
 * @module tests/config/server-config.test
 */

import { JsonRpcErrorCode } from '@cyanheads/mcp-ts-core/errors';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

/** The configuration is parsed once per process, so every case loads the module afresh. */
async function readConfig(value: string | undefined) {
  vi.stubEnv('LIFECYCLE_CLAMP_LIMITS', value);
  const { getServerConfig } = await import('@/config/server-config.js');
  return getServerConfig;
}

describe('LIFECYCLE_CLAMP_LIMITS', () => {
  // Reads the framework from disk once, so the first case does no more than the others.
  beforeAll(async () => {
    await import('@/config/server-config.js');
  });

  beforeEach(() => {
    vi.resetModules();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it.each([
    ['unset', undefined, true],
    ['empty', '', true],
    ['true', 'true', true],
    ['1', '1', true],
    ['ON', 'ON', true],
    ['false', 'false', false],
    ['0', '0', false],
    ['Off', 'Off', false],
  ])('%s', async (_, value, clampLimits) => {
    const getServerConfig = await readConfig(value);
    expect(getServerConfig()).toEqual({ clampLimits });
  });

  it.each(['maybe', '2', 'null'])('refuses %s and names the variable', async (value) => {
    const getServerConfig = await readConfig(value);
    expect(getServerConfig).toThrow(
      expect.objectContaining({
        code: JsonRpcErrorCode.ConfigurationError,
        message: expect.stringContaining('LIFECYCLE_CLAMP_LIMITS'),
      }),
    );
  });
});
