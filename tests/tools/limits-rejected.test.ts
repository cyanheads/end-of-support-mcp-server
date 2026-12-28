/**
 * @fileoverview The `limit` of the three list tools with `LIFECYCLE_CLAMP_LIMITS` off: a limit above
 * the cap is refused. The setting is read once per process, so this is a file of its own.
 * @module tests/tools/limits-rejected.test
 */

import type { AnyToolDefinition } from '@cyanheads/mcp-ts-core';
import { JsonRpcErrorCode } from '@cyanheads/mcp-ts-core/errors';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { getProductTool } from '@/mcp-server/tools/definitions/get-product.tool.js';
import { listExpiringTool } from '@/mcp-server/tools/definitions/list-expiring.tool.js';
import { searchProductsTool } from '@/mcp-server/tools/definitions/search-products.tool.js';
import type { SnapshotService } from '@/services/snapshot/snapshot-service.js';
import { loadSnapshotService } from '../helpers/loaded-service.js';
import { callTool, failTool } from '../helpers/tool-calls.js';

let service: SnapshotService;

beforeAll(async () => {
  vi.stubEnv('LIFECYCLE_CLAMP_LIMITS', 'false');
  service = await loadSnapshotService();
});

afterAll(async () => {
  vi.unstubAllEnvs();
  await service.stop();
});

const LISTS: readonly (readonly [string, AnyToolDefinition, Record<string, unknown>, number])[] = [
  ['lifecycle_get_product', getProductTool, { product: 'python' }, 500],
  ['lifecycle_search_products', searchProductsTool, {}, 500],
  ['lifecycle_list_expiring', listExpiringTool, {}, 2500],
];

describe.each(LISTS)('%s', (_, definition, input, cap) => {
  it.each([cap + 1, 1e20])('refuses a limit of %d and names the most it takes', async (limit) => {
    const failure = await failTool(definition, { ...input, limit });
    expect(failure).toMatchObject({
      code: JsonRpcErrorCode.ValidationError,
      message: `limit can be at most ${cap}.`,
      data: { field: 'limit', maximum: cap },
    });
    expect(failure.text).toContain(`limit can be at most ${cap}.`);
  });

  it('still serves the cap', async () => {
    const { data } = await callTool(definition, { ...input, limit: cap });
    expect((data as { notice?: string }).notice ?? '').not.toContain('limit');
  });

  it('refuses it for an empty list as well', async () => {
    const nothing = definition === getProductTool ? { product: 'centos' } : { category: 'nope' };
    const { code } = await failTool(definition, { ...nothing, limit: cap + 1 });
    expect(code).toBe(JsonRpcErrorCode.ValidationError);
  });
});

it('rejects 501 inventory items when clamping is disabled', async () => {
  const { checkVersionsTool } = await import(
    '@/mcp-server/tools/definitions/check-versions.tool.js'
  );
  const items = Array.from({ length: 501 }, () => 'node 20');
  const failure = await failTool(checkVersionsTool, { items });
  expect(failure.code).toBe(JsonRpcErrorCode.InvalidParams);
  expect(failure.text).toContain('500');
});
