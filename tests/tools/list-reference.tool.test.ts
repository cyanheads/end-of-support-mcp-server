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
import {
  CATALOG_TOPICS,
  findAbsentCatalogEntry,
} from '@/mcp-server/tools/shared/reference-topics.js';
import { buildSnapshotIndex } from '@/services/snapshot/snapshot-index.js';
import type { SnapshotService } from '@/services/snapshot/snapshot-service.js';
import { parseCatalog } from '@/services/snapshot/upstream-schema.js';
import { catalogBody, catalogIndex } from '../helpers/catalog.js';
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

  it('matching rule for devices describes ignored attributes and Apple hardware identifiers', async () => {
    const { byName } = await read('matching');
    const devices = byName.get('rule: devices')?.description ?? '';
    expect(devices).toContain('colors');
    expect(devices).toContain('Wi-Fi');
    expect(devices).toContain('iPhone11,2');
    expect(devices).toContain('Mac14,2');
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
    const { byName, entries } = await read('identifiers');
    expect(entries.map(({ count, name }) => [name, count])).toEqual([
      ['cpe', 510],
      ['purl', 1156],
      ['repology', 276],
    ]);
    expect(byName.get('repology')?.description).toContain('prefix:name');
    expect(byName.get('repology')?.description).toContain('product input');
    expect(byName.get('repology')?.description).not.toContain('They are not looked up as input.');
  });

  it('coverage counts products and models, and names what is absent', async () => {
    const { byName, entries } = await read('coverage');
    expect(byName.get('products')).toMatchObject({
      count: 490,
      description: expect.stringContaining('9618'),
    });
    expect(byName.get('samsung-mobile')).toMatchObject({
      count: 448,
      url: 'https://endoflife.date/samsung-mobile',
    });
    expect(byName.has('claude')).toBe(true);
    for (const [absent, url] of [
      ['ChromeOS', 'https://support.google.com/chrome/a/answer/6220366'],
      ['Google Gemini', 'https://aistudio.google.com/docs/deprecations'],
      ['TP-Link', 'https://www.tp-link.com/us/support/faq/3562/'],
      ['NETGEAR', 'https://www.netgear.com/about/eos/'],
      ['Linksys', 'https://www.linksys.com/pages/linksys-product-end-of-life'],
      ['Huawei phones', 'https://consumer.huawei.com/en/support/bulletin/'],
      ['SonicWall SonicOS', 'https://www.sonicwall.com/support/product-lifecycle-tables/'],
      ['Synology DSM', 'https://kb.synology.com/en-us/WP/Software_Life_Cycle_Policy/2'],
      ['Xiaomi phones', 'https://trust.mi.com/misrc/updates/phone'],
    ] as const) {
      expect(byName.get(`not tracked: ${absent}`)?.url, absent).toBe(url);
    }
    expect(byName.get('not tracked: Google Gemini')?.description).toContain(
      'Google Cloud https://docs.cloud.google.com/gemini/platform/models/model-versions',
    );
    for (const entry of entries) {
      expect(entry.description).not.toContain('listed above');
    }
  });

  it('retires an absent entry dynamically for both hyphenated and word-level products', () => {
    const body = catalogBody();
    const [template] = body.result.filter(({ name }) => name === 'postgresql');
    if (!template) throw new Error('The fixture has no PostgreSQL.');
    const chromeOs = { ...template, name: 'chrome-os', label: 'Chrome OS', aliases: [] };
    const synology = { ...template, name: 'synology', label: 'Synology', aliases: [] };
    const router = { ...template, name: 'tp-link', label: 'TP-Link', aliases: [] };
    const index = buildSnapshotIndex(
      parseCatalog({
        ...body,
        result: [...body.result, chromeOs, synology, router],
        total: body.total + 3,
      }),
    );
    const coverageNames = CATALOG_TOPICS.coverage(index).map(({ name }) => name);
    expect(coverageNames).not.toContain('not tracked: ChromeOS');
    expect(coverageNames).not.toContain('not tracked: Synology DSM');
    expect(coverageNames).toContain('not tracked: Google Gemini');
    expect(coverageNames).not.toContain('not tracked: TP-Link');
    expect(coverageNames).toContain('not tracked: NETGEAR');
    expect(coverageNames).toContain('not tracked: Linksys');
    expect(findAbsentCatalogEntry(index, 'TP Link Archer C7')).toBeUndefined();
    expect(findAbsentCatalogEntry(index, 'NETGEAR R7000')?.url).toBe(
      'https://www.netgear.com/about/eos/',
    );
    expect(findAbsentCatalogEntry(index, 'Chrome OS 120')).toBeUndefined();
    expect(findAbsentCatalogEntry(index, 'Synology DSM 7.2')).toBeUndefined();
    expect(findAbsentCatalogEntry(index, 'Google Gemini')?.name).toBe('Google Gemini');
    // Substrings inside unrelated product names never trigger `dsm`.
    expect(findAbsentCatalogEntry(catalogIndex(), 'amazon-rds-mariadb')).toBeUndefined();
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
