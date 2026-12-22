/**
 * @fileoverview One pass over everything the server ships: each tool answers a typical question, and
 * the definitions pass the framework's own checks.
 * @module tests/smoke/definitions.smoke.test
 */

import { validateDefinitions } from '@cyanheads/mcp-ts-core';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { checkVersionsTool } from '@/mcp-server/tools/definitions/check-versions.tool.js';
import { getProductTool } from '@/mcp-server/tools/definitions/get-product.tool.js';
import { listExpiringTool } from '@/mcp-server/tools/definitions/list-expiring.tool.js';
import { listReferenceTool } from '@/mcp-server/tools/definitions/list-reference.tool.js';
import { searchProductsTool } from '@/mcp-server/tools/definitions/search-products.tool.js';
import type { SnapshotService } from '@/services/snapshot/snapshot-service.js';
import { loadSnapshotService } from '../helpers/loaded-service.js';
import { callTool } from '../helpers/tool-calls.js';

let service: SnapshotService;

beforeAll(async () => {
  service = await loadSnapshotService();
}, 60_000);

afterAll(() => service.stop());

it('has no definition the framework objects to', () => {
  const { errors, warnings } = validateDefinitions({
    tools: [
      checkVersionsTool,
      getProductTool,
      searchProductsTool,
      listExpiringTool,
      listReferenceTool,
    ],
  });
  expect(errors).toEqual([]);
  expect(warnings).toEqual([]);
});

it('checks an inventory, then follows each lead with the tool it names', async () => {
  const { data: checked } = await callTool(checkVersionsTool, {
    items: [
      { product: 'node', version: '20.11.1' },
      { product: 'Windows 10 Home' },
      { product: 'Galaxy S21' },
      { product: 'Zoom' },
    ],
  });
  expect(checked.results.map(({ outcome }) => outcome)).toEqual([
    'matched',
    'ambiguous_cycle',
    'matched',
    'product_not_found',
  ]);

  const { data: product } = await callTool(getProductTool, {
    product: checked.results[1]?.product ?? '',
    include_ended: true,
    limit: 500,
  });
  const listed = product.cycles?.map(({ name }) => name) ?? [];
  for (const { name } of checked.results[1]?.candidates ?? []) expect(listed).toContain(name);

  const { data: found } = await callTool(searchProductsTool, { text: 'galaxy s21' });
  expect(found.products.map(({ name }) => name)).toEqual([checked.results[2]?.product]);

  const { data: expiring } = await callTool(listExpiringTool, { products: ['node 22', 'node 24'] });
  expect(expiring.scope?.map(({ status }) => status)).toEqual(['maintenance', 'maintenance']);

  const { data: reference } = await callTool(listReferenceTool, { topic: 'status' });
  expect(reference.entries.map(({ name }) => name)).toContain(
    `status: ${checked.results[0]?.status}`,
  );
});
