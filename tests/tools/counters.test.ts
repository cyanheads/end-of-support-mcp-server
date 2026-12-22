/**
 * @fileoverview The two counters of the tool layer. Metrics leave the process through the framework, so
 * its instrument is the one thing replaced.
 * @module tests/tools/counters.test
 */

import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { checkVersionsTool } from '@/mcp-server/tools/definitions/check-versions.tool.js';
import { getProductTool } from '@/mcp-server/tools/definitions/get-product.tool.js';
import { listExpiringTool } from '@/mcp-server/tools/definitions/list-expiring.tool.js';
import { searchProductsTool } from '@/mcp-server/tools/definitions/search-products.tool.js';
import type { SnapshotService } from '@/services/snapshot/snapshot-service.js';
import { loadSnapshotService } from '../helpers/loaded-service.js';
import { callTool } from '../helpers/tool-calls.js';

const recorded = vi.hoisted((): [name: string, value: number, attributes: unknown][] => []);

vi.mock('@cyanheads/mcp-ts-core/utils', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@cyanheads/mcp-ts-core/utils')>()),
  createCounter: (name: string) => ({
    add: (value: number, attributes: unknown) => recorded.push([name, value, attributes]),
  }),
}));

let service: SnapshotService;

beforeAll(async () => {
  service = await loadSnapshotService();
});

afterAll(() => service.stop());

beforeEach(() => {
  recorded.length = 0;
});

it('counts the items of a batch by outcome, repeats included', async () => {
  await callTool(checkVersionsTool, {
    items: ['node 20', 'node 20', 'node 22', 'Windows 11', 'Zoom'] as never,
  });
  expect(recorded).toEqual([
    ['lifecycle.check.outcome', 3, { outcome: 'matched' }],
    ['lifecycle.check.outcome', 1, { outcome: 'ambiguous_cycle' }],
    ['lifecycle.check.outcome', 1, { outcome: 'product_not_found' }],
  ]);
});

it('counts each lowered limit once, by tool', async () => {
  await callTool(getProductTool, { product: 'python', limit: 500 });
  await callTool(searchProductsTool, { limit: 500 });
  await callTool(listExpiringTool, { limit: 2500 });
  expect(recorded).toEqual([]);

  await callTool(getProductTool, { product: 'python', limit: 501 });
  await callTool(searchProductsTool, { limit: 1e20 });
  await callTool(listExpiringTool, { limit: 2501 });
  expect(recorded).toEqual([
    ['lifecycle.limit.clamped', 1, { tool: 'lifecycle_get_product' }],
    ['lifecycle.limit.clamped', 1, { tool: 'lifecycle_search_products' }],
    ['lifecycle.limit.clamped', 1, { tool: 'lifecycle_list_expiring' }],
  ]);
});
