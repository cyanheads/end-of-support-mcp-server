/**
 * @fileoverview The `limit` and `offset` of the three list tools with the server's default setting: a
 * limit above the cap is lowered, and the caller is told.
 * @module tests/tools/limits.test
 */

import { type AnyToolDefinition, z } from '@cyanheads/mcp-ts-core';
import { JsonRpcErrorCode } from '@cyanheads/mcp-ts-core/errors';
import { createMockLogger } from '@cyanheads/mcp-ts-core/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { getProductTool } from '@/mcp-server/tools/definitions/get-product.tool.js';
import { listExpiringTool } from '@/mcp-server/tools/definitions/list-expiring.tool.js';
import { searchProductsTool } from '@/mcp-server/tools/definitions/search-products.tool.js';
import { cutPage } from '@/mcp-server/tools/shared/list-page.js';
import type { SnapshotService } from '@/services/snapshot/snapshot-service.js';
import { loadSnapshotService } from '../helpers/loaded-service.js';
import { callTool, failTool } from '../helpers/tool-calls.js';

let service: SnapshotService;

beforeAll(async () => {
  service = await loadSnapshotService();
});

afterAll(() => service.stop());

interface ListCase {
  readonly cap: number;
  readonly definition: AnyToolDefinition;
  /** Lists more than 25 rows. */
  readonly input: Record<string, unknown>;
  /** The output field that holds the rows. */
  readonly rows: string;
  readonly total: number;
}

const LISTS: readonly ListCase[] = [
  {
    definition: getProductTool,
    input: { product: 'samsung-mobile', include_ended: true },
    rows: 'cycles',
    cap: 500,
    total: 448,
  },
  { definition: searchProductsTool, input: {}, rows: 'products', cap: 500, total: 490 },
  {
    definition: listExpiringTool,
    input: { from: '0001-01-01', to: '9999-12-31' },
    rows: 'events',
    cap: 2500,
    total: 8338,
  },
];

describe.each(LISTS)('$definition.name', ({ cap, definition, input, rows, total }) => {
  async function call(paging: Record<string, unknown>) {
    const { data } = await callTool(definition, { ...input, ...paging });
    const reply = data as { next_offset?: number; notice?: string; total: number };
    return { ...reply, shown: (data as Record<string, unknown[]>)[rows]?.length };
  }

  it('returns 25 rows unless told otherwise', async () => {
    expect(await call({})).toMatchObject({ shown: 25, total, next_offset: 25 });
  });

  it('returns exactly the limit asked for', async () => {
    expect(await call({ limit: 1 })).toMatchObject({ shown: 1, next_offset: 1 });
    expect(await call({ limit: 137, offset: 5 })).toMatchObject({ shown: 137, next_offset: 142 });
  });

  it('serves the cap itself without a word', async () => {
    const { notice = '', shown } = await call({ limit: cap });
    expect(shown).toBe(Math.min(cap, total));
    expect(notice).not.toContain('limit');
  });

  it.each([cap + 1, 1e20])('lowers a limit of %d to the cap and says so', async (limit) => {
    const result = await call({ limit });
    expect(result.shown).toBe(Math.min(cap, total));
    expect(result.total).toBe(total);
    const more = total > cap ? ' Continue with next_offset.' : '';
    expect(result.notice?.split('\n')).toContain(
      `limit ${limit} is above the most this tool returns in one call, so ${cap} was used.${more}`,
    );
    expect(result.next_offset).toBe(total > cap ? cap : undefined);
  });

  it.each([0, -1, 1.5])('refuses a limit of %j', async (limit) => {
    const { code, text } = await failTool(definition, { ...input, limit });
    expect(code).toBe(JsonRpcErrorCode.InvalidParams);
    expect(text).toContain('limit');
  });

  it.each([-1, 0.5])('refuses an offset of %j', async (offset) => {
    const { code, text } = await failTool(definition, { ...input, offset });
    expect(code).toBe(JsonRpcErrorCode.InvalidParams);
    expect(text).toContain('offset');
  });

  it.each([total, 1e20])('has an empty page and a way back at offset %d', async (offset) => {
    const result = await call({ offset });
    expect(result).toMatchObject({ shown: 0, total });
    expect(result).not.toHaveProperty('next_offset');
    expect(result.notice?.split('\n')).toContain(
      `offset ${offset} is past the last of ${total} ${rows}. Start again at offset 0.`,
    );
  });

  it('does not advertise a maximum it would not enforce', () => {
    const { properties = {} } = z.toJSONSchema(definition.input, { io: 'input' });
    for (const field of ['limit', 'offset']) {
      expect(properties[field]).not.toHaveProperty('maximum');
      expect(properties[field]).toHaveProperty('minimum');
    }
  });
});

describe('cutPage', () => {
  it('logs a lowered limit once, with what was asked for', () => {
    const log = createMockLogger();
    const all = Array.from({ length: 12 }, (_, i) => i);
    const request = { tool: 'some_tool', rows: 'rows', cap: 10, offset: 0 };
    cutPage({ log }, all, { ...request, limit: 10 });
    expect(log.calls).toHaveLength(0);
    cutPage({ log }, all, { ...request, limit: 11 });
    expect(log.calls).toEqual([
      expect.objectContaining({
        level: 'notice',
        data: { tool: 'some_tool', requested: 11, cap: 10 },
      }),
    ]);
  });
});
