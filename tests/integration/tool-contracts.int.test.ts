/**
 * @fileoverview The public contract of all five tools: input and output schemas, required enrichment on
 * every path, rendering, and the two halves of an error.
 * @module tests/integration/tool-contracts.int.test
 */

import { JsonRpcErrorCode } from '@cyanheads/mcp-ts-core/errors';
import { toolContractSuite } from '@cyanheads/mcp-ts-core/testing/vitest';
import { afterAll, beforeAll } from 'vitest';
import { checkVersionsTool } from '@/mcp-server/tools/definitions/check-versions.tool.js';
import { getProductTool } from '@/mcp-server/tools/definitions/get-product.tool.js';
import { listExpiringTool } from '@/mcp-server/tools/definitions/list-expiring.tool.js';
import { listReferenceTool } from '@/mcp-server/tools/definitions/list-reference.tool.js';
import { searchProductsTool } from '@/mcp-server/tools/definitions/search-products.tool.js';
import type { SnapshotService } from '@/services/snapshot/snapshot-service.js';
import { loadSnapshotService } from '../helpers/loaded-service.js';

let service: SnapshotService;

beforeAll(async () => {
  service = await loadSnapshotService();
}, 60_000);

afterAll(() => service.stop());

toolContractSuite(checkVersionsTool, {
  success: [
    { name: 'a match', input: { items: [{ product: 'node', version: '20.11.1' }] } },
    { name: 'several cycles', input: { items: [{ product: 'Windows 10' }] } },
    { name: 'no version', input: { items: [{ product: 'iphone' }] } },
    { name: 'no such cycle', input: { items: [{ product: 'elasticsearch', version: '8.11.1' }] } },
    { name: 'a shared name', input: { items: [{ product: 'Java 17' }] } },
    { name: 'nothing found', input: { items: [{ product: 'Zoom' }] } },
  ],
  errors: [
    { name: 'no items', input: { items: [] }, code: JsonRpcErrorCode.InvalidParams },
    {
      name: 'an unknown key',
      input: { items: [{ product: 'node', cycle: '20' }] } as never,
      code: JsonRpcErrorCode.InvalidParams,
    },
  ],
});

toolContractSuite(getProductTool, {
  success: [
    { name: 'a page under the cap', input: { product: 'nodejs', include_identifiers: true } },
    {
      name: 'a page cut at the cap',
      input: { product: 'samsung-mobile', include_ended: true, limit: 501 },
    },
    {
      name: 'a page that ends before the list does',
      input: { product: 'samsung-mobile', include_ended: true, limit: 10 },
      expected: { next_offset: 10, total: 448 },
    },
    {
      name: 'no cycles',
      input: { product: 'nodejs', cycle_filter: 'nope' },
      expected: { cycles: [], total: 0 },
    },
    {
      name: 'a shared name',
      input: { product: 'java' },
      expected: { outcome: 'ambiguous_product' },
    },
    {
      name: 'nothing found',
      input: { product: 'Zoom' },
      expected: { outcome: 'product_not_found' },
    },
  ],
  errors: [
    { name: 'a blank product', input: { product: ' ' }, code: JsonRpcErrorCode.InvalidParams },
  ],
});

toolContractSuite(searchProductsTool, {
  success: [
    { name: 'a page under the cap', input: { text: 'windows' } },
    { name: 'a page cut at the cap', input: { limit: 501 } },
    { name: 'a page that ends before the list does', input: {}, expected: { next_offset: 25 } },
    { name: 'no products', input: { tag: 'nope' }, expected: { products: [], total: 0 } },
  ],
  errors: [
    { name: 'a fractional limit', input: { limit: 1.5 }, code: JsonRpcErrorCode.InvalidParams },
  ],
});

toolContractSuite(listExpiringTool, {
  success: [
    { name: 'a page under the cap', input: { products: ['EKS'], to: '2027-12-31' } },
    {
      name: 'a page cut at the cap',
      input: { from: '0001-01-01', to: '9999-12-31', limit: 2501 },
      expected: { next_offset: 2500 },
    },
    { name: 'a page that ends before the list does', input: {}, expected: { next_offset: 25 } },
    {
      name: 'no events',
      input: { from: '2099-01-01', to: '2099-12-31' },
      expected: { events: [], total: 0 },
    },
    {
      name: 'nothing in scope',
      input: { products: ['Zoom'] },
      expected: { events: [], scope: [], total: 0, undated_count: 0 },
    },
  ],
  errors: [
    {
      name: 'a window that ends before it starts',
      input: { from: '2027-02-01', to: '2027-01-01' },
      code: JsonRpcErrorCode.ValidationError,
      reason: 'invalid_window',
    },
    {
      name: 'a day that does not exist',
      input: { from: '2027-02-30' },
      code: JsonRpcErrorCode.ValidationError,
      reason: 'invalid_window',
    },
  ],
});

toolContractSuite(listReferenceTool, {
  success: (
    [
      'status',
      'matching',
      'find_version',
      'product_notes',
      'categories',
      'tags',
      'identifiers',
      'coverage',
      'data',
    ] as const
  ).map((topic) => ({ name: `topic ${topic}`, input: { topic }, expected: { topic } })),
  errors: [
    {
      name: 'an unknown topic',
      input: { topic: 'nope' } as never,
      code: JsonRpcErrorCode.InvalidParams,
    },
  ],
});
