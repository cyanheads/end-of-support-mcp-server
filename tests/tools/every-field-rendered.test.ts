/**
 * @fileoverview Both halves of a result carry the same data. Every value of `structuredContent` is
 * traced into the text a CommonMark client shows, at every depth, with text that breaks naive
 * rendering. A field added to an output without a rendering, or without a case here, fails.
 * @module tests/tools/every-field-rendered.test
 */

import type { AnyToolDefinition } from '@cyanheads/mcp-ts-core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { checkVersionsTool } from '@/mcp-server/tools/definitions/check-versions.tool.js';
import { getProductTool } from '@/mcp-server/tools/definitions/get-product.tool.js';
import { listExpiringTool } from '@/mcp-server/tools/definitions/list-expiring.tool.js';
import { listReferenceTool } from '@/mcp-server/tools/definitions/list-reference.tool.js';
import { searchProductsTool } from '@/mcp-server/tools/definitions/search-products.tool.js';
import type { SnapshotService } from '@/services/snapshot/snapshot-service.js';
import { loadSnapshotService } from '../helpers/loaded-service.js';
import { type FieldReport, listFields, probeFields } from '../helpers/rendered-fields.js';
import { callTool } from '../helpers/tool-calls.js';

let service: SnapshotService;

beforeAll(async () => {
  service = await loadSnapshotService();
});

afterAll(() => service.stop());

/** Inputs that reach every field of each output between them. */
const CASES: readonly (readonly [AnyToolDefinition, readonly Record<string, unknown>[]])[] = [
  [
    checkVersionsTool,
    [
      // Two targets, a newer patch, and a phase of each state.
      { items: [{ product: 'ubuntu', version: '22.04' }] },
      // Other cycles for the same words, some with a date that is only a lower bound.
      { items: ['FreeBSD 14'] },
      // Targets whose own dates are lower bounds.
      { items: ['FreeBSD 13', 'temurin 11'] },
      // Patched after the end.
      { items: ['kafka_2.13-3.6.0'] },
      // A recommended replacement.
      { items: ['claude-3-5-sonnet-20241022'] },
      // Candidates, with and without agreement.
      { items: ['Windows 10 Home'] },
      { items: ['claude'] },
      // Products that share a name, with one cycle or several.
      { items: ['Oracle 19', { product: 'java', version: '17' }] },
      // A system underneath, with a remark on the evidence.
      { items: [{ product: 'linux', version: '4.18.0-513.el8' }, 'nginx on FreeBSD 15.1'] },
    ],
  ],
  [
    getProductTool,
    [
      { product: 'ubuntu', include_identifiers: true, limit: 3 },
      // Sales dates, custom fields, and a note.
      { product: 'iphone', include_ended: true, limit: 2, offset: 20 },
      { product: 'Java 17' },
      { product: 'Oracle 19' },
      { product: 'claude', limit: 2 },
    ],
  ],
  [
    searchProductsTool,
    [{ text: 'windows 11', limit: 5 }, { text: 'freebsd' }, { tag: 'java-runtime', limit: 10 }],
  ],
  [
    listExpiringTool,
    [
      { phases: ['standard', 'extended'], limit: 10 },
      { products: ['EKS 1.34'] },
      {
        products: ['Windows 11', 'eclipse-temurin', 'nodejs 20', 'Zoom'],
        phases: ['standard', 'extended'],
        to: '2030-01-01',
        limit: 10,
      },
    ],
  ],
  [
    listReferenceTool,
    // The names in topic `data` are the server's own, so they are not escaped there.
    ['status', 'product_notes', 'tags', 'coverage'].map((topic) => ({ topic })),
  ],
];

describe.each(CASES)('$name', (definition, inputs) => {
  const reports: FieldReport[] = [];

  if (definition === checkVersionsTool) {
    it('renders the unchecked range', async () => {
      const items = Array.from({ length: 501 }, () => ({ product: 'Zoom' }));
      const { data } = await callTool(checkVersionsTool, { items });
      // Probe the range by itself. Rendering 500 repeated results per marker would be quadratic.
      const report = probeFields(checkVersionsTool, { ...data, results: [] });
      reports.push(report);
      expect(report.missing).toEqual([]);
    });
  }

  it.each(inputs.map((input) => [JSON.stringify(input), input] as const))(
    'shows every value of %s',
    async (_, input) => {
      const { data } = await callTool(definition, input);
      const report = probeFields(definition, data);
      reports.push(report);
      expect(report.missing).toEqual([]);
    },
  );

  it('has a case for every field', () => {
    const reached = new Set(reports.flatMap(({ rendered }) => rendered));
    expect(listFields(definition).filter((field) => !reached.has(field))).toEqual([]);
  });
});
