/**
 * @fileoverview Property-based coverage of the inputs that take free text: no input crashes a handler,
 * reaches a prototype, or puts a path or stack frame into an error.
 * @module tests/fuzz/tools.fuzz.test
 */

import { fuzzTool } from '@cyanheads/mcp-ts-core/testing/fuzz';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { checkVersionsTool } from '@/mcp-server/tools/definitions/check-versions.tool.js';
import { getProductTool } from '@/mcp-server/tools/definitions/get-product.tool.js';
import { listExpiringTool } from '@/mcp-server/tools/definitions/list-expiring.tool.js';
import { searchProductsTool } from '@/mcp-server/tools/definitions/search-products.tool.js';
import type { SnapshotService } from '@/services/snapshot/snapshot-service.js';
import { loadSnapshotService } from '../helpers/loaded-service.js';

const OPTIONS = { numRuns: 60, numAdversarial: 40, seed: 20_261_222 };

let service: SnapshotService;

beforeAll(async () => {
  service = await loadSnapshotService();
}, 60_000);

afterAll(() => service.stop());

it.each([
  ['lifecycle_check_versions', () => fuzzTool(checkVersionsTool, OPTIONS)],
  ['lifecycle_get_product', () => fuzzTool(getProductTool, OPTIONS)],
  ['lifecycle_search_products', () => fuzzTool(searchProductsTool, OPTIONS)],
  ['lifecycle_list_expiring', () => fuzzTool(listExpiringTool, OPTIONS)],
])(
  '%s survives generated and hostile input',
  async (_, fuzz) => {
    const report = await fuzz();
    expect(report.crashes).toEqual([]);
    expect(report.leaks).toEqual([]);
    expect(report.prototypePollution).toBe(false);
  },
  60_000,
);
