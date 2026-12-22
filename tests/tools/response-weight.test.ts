/**
 * @fileoverview The heaviest answers a client can ask for in one call. A batch of 500 items shares one
 * text per product and note, and lists are cut inside each result, so both halves stay near 1 MB.
 * @module tests/tools/response-weight.test
 */

import { afterAll, beforeAll, expect, it } from 'vitest';
import { checkVersionsTool } from '@/mcp-server/tools/definitions/check-versions.tool.js';
import { listExpiringTool } from '@/mcp-server/tools/definitions/list-expiring.tool.js';
import type { SnapshotService } from '@/services/snapshot/snapshot-service.js';
import { loadSnapshotService } from '../helpers/loaded-service.js';
import { callTool } from '../helpers/tool-calls.js';

const MAX_BYTES = 1_100_000;

let service: SnapshotService;

beforeAll(async () => {
  service = await loadSnapshotService();
});

afterAll(() => service.stop());

function weigh({ data, text }: { data: unknown; text: string }) {
  return { structured: Buffer.byteLength(JSON.stringify(data)), text: Buffer.byteLength(text) };
}

it.each(['Windows 11', 'Windows 10 Home', 'Java 8'])(
  '500 times %s stays under 1.1 MB in each half',
  async (product) => {
    const reply = await callTool(checkVersionsTool, {
      items: Array.from({ length: 500 }, () => ({ product })),
    });
    expect(reply.data.results).toHaveLength(500);
    const { structured, text } = weigh(reply);
    expect(structured).toBeLessThan(MAX_BYTES);
    expect(text).toBeLessThan(MAX_BYTES);
    // Neither half is a summary of the other.
    expect(Math.min(structured, text)).toBeGreaterThan(MAX_BYTES / 3);
  },
);

it('a full page of ends stays under 1.1 MB in each half', async () => {
  const reply = await callTool(listExpiringTool, {
    from: '0001-01-01',
    to: '9999-12-31',
    phases: ['active', 'standard', 'extended'],
    limit: 2500,
  });
  expect(reply.data.events).toHaveLength(2500);
  const { structured, text } = weigh(reply);
  expect(structured).toBeLessThan(MAX_BYTES);
  expect(text).toBeLessThan(MAX_BYTES);
});
