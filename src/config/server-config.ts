/**
 * @fileoverview Server-specific configuration, parsed from the environment on first use. Transport,
 * logging, telemetry, and usage reporting are framework variables.
 * @module config/server-config
 */

import { z } from '@cyanheads/mcp-ts-core';
import { parseEnvConfig } from '@cyanheads/mcp-ts-core/config';

const ServerConfigSchema = z.object({
  clampLimits: z
    .stringbool()
    .default(true)
    .describe(
      'Lower oversized page limits and check the first 500 of up to 5,000 inventory items with a notice. When false, reject oversized pages and inventories over 500.',
    ),
});

/** The parsed server configuration. */
export type ServerConfig = z.infer<typeof ServerConfigSchema>;

let config: ServerConfig | undefined;

/**
 * Returns the server configuration. Throws `ConfigurationError` on an invalid value, so call it once
 * in `setup()` to fail at startup.
 */
export function getServerConfig(): ServerConfig {
  config ??= parseEnvConfig(ServerConfigSchema, { clampLimits: 'LIFECYCLE_CLAMP_LIMITS' });
  return config;
}
