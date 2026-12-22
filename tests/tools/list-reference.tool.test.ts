/**
 * @fileoverview Tests for `lifecycle_list_reference` over a loaded catalog: every topic, and that
 * whatever the other tools return is explained here. The states of the catalog have a suite of their own.
 * @module tests/tools/list-reference.tool.test
 */

import { readFileSync } from 'node:fs';
import { z } from '@cyanheads/mcp-ts-core';
import { JsonRpcErrorCode } from '@cyanheads/mcp-ts-core/errors';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { checkVersionsTool } from '@/mcp-server/tools/definitions/check-versions.tool.js';
import { listReferenceTool } from '@/mcp-server/tools/definitions/list-reference.tool.js';
import { searchProductsTool } from '@/mcp-server/tools/definitions/search-products.tool.js';
import type { SnapshotService } from '@/services/snapshot/snapshot-service.js';
import { catalogBody } from '../helpers/catalog.js';
import { readMarkdown } from '../helpers/commonmark.js';
import { loadSnapshotService } from '../helpers/loaded-service.js';
import { callTool, failTool } from '../helpers/tool-calls.js';

let service: SnapshotService;

beforeAll(async () => {
  service = await loadSnapshotService();
});

afterAll(() => service.stop());

type Topic = Parameters<typeof callTool<typeof listReferenceTool>>[1]['topic'];

const TOPICS = [
  'status',
  'matching',
  'find_version',
  'product_notes',
  'categories',
  'tags',
  'identifiers',
  'coverage',
  'data',
] as const satisfies readonly Topic[];

async function read(topic: Topic) {
  const { data } = await callTool(listReferenceTool, { topic });
  return { ...data, byName: new Map(data.entries.map((entry) => [entry.name, entry])) };
}

/** How often each value occurs. */
function tally(values: readonly string[]): Record<string, number> {
  return Object.fromEntries(
    [...Map.groupBy(values, (value) => value)].map(([value, all]) => [value, all.length]),
  );
}

/** Every closed set of values in a JSON Schema, by the name of its field. */
function enumsOf(schema: unknown, name = '', found = new Map<string, Set<string>>()) {
  if (typeof schema !== 'object' || schema === null) return found;
  const { enum: values, ...rest } = schema as { enum?: string[] };
  if (values) found.set(name, new Set([...(found.get(name) ?? []), ...values]));
  for (const [key, part] of Object.entries(rest)) {
    const isStructure = ['items', 'properties', 'anyOf'].includes(key) || /^\d+$/.test(key);
    enumsOf(part, isStructure ? name : key, found);
  }
  return found;
}

describe('every topic', () => {
  it.each(TOPICS)('%s has entries with a name and a text, none twice', async (topic) => {
    const { attribution, checked_on, entries, topic: echoed } = await read(topic);
    expect(echoed).toBe(topic);
    expect(entries.length).toBeGreaterThan(2);
    expect(entries.filter(({ description, name }) => !name || !description)).toEqual([]);
    const names = entries.map(({ name }) => name);
    expect(names).toEqual([...new Set(names)]);
    expect({ attribution, checked_on }).toEqual({
      attribution: 'Data: endoflife.date contributors (MIT), https://endoflife.date',
      checked_on: '2026-12-22',
    });
  });

  it.each([
    ['one it does not have', { topic: 'everything' }],
    ['none', {}],
  ])('refuses %s', async (_, input) => {
    expect((await failTool(listReferenceTool, input)).code).toBe(JsonRpcErrorCode.InvalidParams);
  });
});

describe('what lifecycle_check_versions returns is explained', () => {
  it.each([
    ['status', ['status', 'phase', 'state', 'date_status', 'standard_support']],
    ['matching', ['outcome', 'matched_by', 'behind_latest', 'relation']],
  ] as const)('in topic %s', async (topic, fields) => {
    const { byName } = await read(topic);
    const enums = enumsOf(z.toJSONSchema(checkVersionsTool.output));
    for (const field of fields) {
      const values = [...(enums.get(field) ?? [])];
      expect(values.length, field).toBeGreaterThan(1);
      // `standard_support` has one entry for both of its values.
      if (byName.has(field)) continue;
      for (const value of values) expect([...byName.keys()]).toContain(`${field}: ${value}`);
    }
  });

  it('down to each note it refers to, in the same words', async () => {
    const { byName } = await read('product_notes');
    const items = catalogBody().result.map(({ name }) => ({ product: name }));
    const extra = [
      { product: 'node', version: '20.11.1' },
      { product: 'eclipse-temurin', version: '17' },
      { product: 'linux', version: '5.15.0-91-generic' },
      { product: 'nginx on Ubuntu 20.04' },
      { product: 'redis:7' },
      { product: 'o1-mini' },
    ];
    const { data: catalogWide } = await callTool(checkVersionsTool, { items });
    const { data: special } = await callTool(checkVersionsTool, { items: extra });
    const notes = [...catalogWide.notes, ...special.notes];
    expect(new Set(special.notes.map(({ id }) => id))).toEqual(
      new Set([
        'extended_support',
        'earliest_date',
        'product:linux',
        'distribution_build',
        'host_distribution',
        'image_os_not_named',
        'product:openai-api-models',
        'replacement_ended',
      ]),
    );
    for (const { id, text } of notes) expect(byName.get(id)?.description, id).toBe(text);
  });
});

describe('the catalog topics', () => {
  it('categories counts the products in each', async () => {
    const { byName, entries } = await read('categories');
    expect(Object.fromEntries(entries.map(({ count, name }) => [name, count]))).toEqual(
      tally(catalogBody().result.map(({ category }) => category)),
    );
    expect(byName.get('standard')?.description).toBe('PCI-DSS, TLS');
    expect(byName.get('os')?.description).toMatch(/^[^,]+, [^,]+, [^,]+, and 65 more$/);
  });

  it('tags counts the products with each', async () => {
    const { entries } = await read('tags');
    expect(Object.fromEntries(entries.map(({ count, name }) => [name, count]))).toEqual(
      tally(catalogBody().result.flatMap(({ tags }) => tags)),
    );
  });

  it('lists values that work as filters', async () => {
    for (const [topic, filter] of [
      ['categories', 'category'],
      ['tags', 'tag'],
    ] as const) {
      const { entries } = await read(topic);
      for (const { count, name } of entries) {
        const { data } = await callTool(searchProductsTool, { [filter]: name, limit: 1 });
        expect(data.total, `${filter} ${name}`).toBe(count);
      }
    }
  });

  it('identifiers counts each kind', async () => {
    const { entries } = await read('identifiers');
    expect(entries.map(({ count, name }) => [name, count])).toEqual([
      ['cpe', 510],
      ['purl', 1156],
      ['repology', 276],
    ]);
  });

  it('coverage counts products and models, and names what is absent', async () => {
    const { byName } = await read('coverage');
    expect(byName.get('products')).toMatchObject({
      count: 490,
      description: expect.stringContaining('9618'),
    });
    expect(byName.get('samsung-mobile')).toMatchObject({
      count: 448,
      url: 'https://endoflife.date/samsung-mobile',
    });
    expect(byName.has('claude')).toBe(true);
    for (const absent of [
      'ChromeOS',
      'Synology DSM',
      'home routers',
      'Xiaomi phones',
      'Huawei phones',
    ]) {
      expect(byName.has(`not tracked: ${absent}`), absent).toBe(true);
    }
  });
});

describe('the data topic', () => {
  it('has the state of a loaded catalog', async () => {
    const { byName, data_generated_at, notice } = await read('data');
    expect(byName.get('catalog')).toMatchObject({ description: 'loaded', count: 490 });
    expect(byName.get('built')?.description).toBe('2026-12-22T00:08:37+00:00');
    expect(byName.get('last checked against the source')?.description).toBe(
      '2026-12-22T12:00:00.000Z',
    );
    expect(byName.get('last failure')?.description).toBe('none');
    expect(byName.get('skipped products')).toMatchObject({ description: 'none', count: 0 });
    expect(data_generated_at).toBe('2026-12-22T00:08:37+00:00');
    expect(notice).toBeUndefined();
  });

  it('has the license of the data, whole, in both halves', async () => {
    const { data, text } = await callTool(listReferenceTool, { topic: 'data' });
    const license = data.entries.find(({ name }) => name === 'license')?.description ?? '';
    const upstream = readFileSync(
      new URL('../fixtures/LICENSE-endoflife.date.txt', import.meta.url),
      'utf8',
    );
    const words = (value: string) => value.split(/\s+/).filter(Boolean).join(' ');
    expect(words(license)).toBe(words(upstream));
    expect(readMarkdown([text])[0]).toContain(license);
  });
});
