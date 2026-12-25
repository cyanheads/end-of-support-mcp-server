/**
 * @fileoverview Tests for `lifecycle_search_products`: each filter alone and combined, the order of the
 * results, why a search came back empty, and paging. Counts are the frozen catalog's own.
 * @module tests/tools/search-products.tool.test
 */

import { JsonRpcErrorCode } from '@cyanheads/mcp-ts-core/errors';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { getProductTool } from '@/mcp-server/tools/definitions/get-product.tool.js';
import { searchProductsTool } from '@/mcp-server/tools/definitions/search-products.tool.js';
import type { SnapshotService } from '@/services/snapshot/snapshot-service.js';
import { catalogBody } from '../helpers/catalog.js';
import { loadSnapshotService } from '../helpers/loaded-service.js';
import { callTool, failTool } from '../helpers/tool-calls.js';

let service: SnapshotService;

beforeAll(async () => {
  service = await loadSnapshotService();
});

afterAll(() => service.stop());

type Input = Parameters<typeof callTool<typeof searchProductsTool>>[1];

const search = async (input: Input) => (await callTool(searchProductsTool, input)).data;

/** The names of everything a search finds, on one page. */
const find = async (input: Input) =>
  (await search({ ...input, limit: 500 })).products.map(({ name }) => name);

const upstreamNames = (wanted: (product: { category: string; tags: string[] }) => boolean) =>
  catalogBody()
    .result.filter(wanted)
    .map(({ name }) => name)
    .toSorted();

describe('a product summary', () => {
  it('has its names, tags, and newest supported release', async () => {
    const { products, total } = await search({ text: 'postgres' });
    expect(total).toBe(products.length);
    expect(products.find(({ name }) => name === 'postgresql')).toEqual({
      name: 'postgresql',
      label: 'PostgreSQL',
      aliases: catalogBody().result.find(({ name }) => name === 'postgresql')?.aliases,
      category: 'database',
      tags: catalogBody().result.find(({ name }) => name === 'postgresql')?.tags,
      supported_cycle_count: 5,
      newest_supported: {
        name: '19',
        label: '19',
        status: 'supported',
        standard_until: '2031-11-19',
      },
      product_url: 'https://endoflife.date/postgresql',
    });
  });

  it('has no newest release when none has standard support', async () => {
    const { products } = await search({ text: 'angularjs' });
    // Paid support for AngularJS goes on, which is not standard support.
    expect(products[0]).toMatchObject({
      name: 'angularjs',
      supported_cycle_count: 0,
      newest_supported: null,
    });
  });
});

describe('text', () => {
  it('lists exact names first, then other names, then products found by a release', async () => {
    expect(await find({ text: 'windows' })).toEqual([
      'windows',
      'windows-embedded',
      'windows-nano-server',
      'windows-powershell',
      'windows-server',
      'windows-server-core',
      'github-actions-runner-images',
      'nvidia',
    ]);
  });

  it.each([
    ['a model', 'galaxy s21', 'samsung-mobile'],
    ['a model written as one word', 'fold 4', 'samsung-mobile'],
    ['a codename', 'jammy', 'ubuntu'],
  ])('finds a product by %s', async (_, text, product) => {
    expect(await find({ text })).toEqual([product]);
  });

  it('puts a product whose alias is the text before those that only hold the word', async () => {
    expect(await find({ text: 'postgres' })).toEqual([
      'postgresql',
      'amazon-aurora-postgresql',
      'amazon-rds-postgresql',
      'azure-database-for-postgresql',
      'heroku-postgres',
    ]);
  });

  it('finds every product of a group name', async () => {
    const found = await find({ text: 'jdk' });
    expect(found).toContain('eclipse-temurin');
    expect(found).toContain('oracle-jdk');
    expect(found).toHaveLength(14);
  });

  it('counts the cycles that matched and names ten of them', async () => {
    const { products } = await search({ text: 'python' });
    expect(products.map(({ name }) => name)).toEqual(['python', 'amazon-glue', 'aws-lambda']);
    const [python, , lambda] = products;
    expect(python).not.toHaveProperty('matched_cycles');
    expect(lambda?.matched_cycles?.count).toBe(11);
    expect(lambda?.matched_cycles?.names).toHaveLength(10);
  });

  it.each([
    ['samsung-mobile', 'galaxy s21', 's21'],
    ['windows', 'windows 11', '11'],
    ['aws-lambda', 'python', 'python'],
    ['ubuntu', 'ubuntu 22.04.3', '22.04.3'],
    ['windows', 'windows 10 home', '10 home'],
    ['samsung-galaxy-watch', 'galaxy watch 4', 'watch 4'],
  ])('counts as many cycles of %s for %s as lifecycle_get_product lists', async (...row) => {
    const [product, text, cycle_filter] = row;
    const { products } = await search({ text });
    const matched = products.find(({ name }) => name === product)?.matched_cycles;
    const { data } = await callTool(getProductTool, {
      product,
      cycle_filter,
      include_ended: true,
      limit: 500,
    });
    expect(matched?.count).toBe(data.total);
    expect(matched?.names).toEqual(data.cycles?.slice(0, 10).map(({ name }) => name));
  });
});

describe('category and tag', () => {
  it.each(['os', 'OS', ' Os '])('reads the category %j in any casing', async (category) => {
    expect(await find({ category })).toEqual(upstreamNames((product) => product.category === 'os'));
  });

  it.each(['java-runtime', 'Java Runtime'])('reads the tag %j', async (tag) => {
    const found = await find({ tag });
    expect(found).toEqual(upstreamNames(({ tags }) => tags.includes('java-runtime')));
    expect(found).toHaveLength(59);
  });

  it('have to hold together', async () => {
    expect(await find({ category: 'os', tag: 'microsoft' })).toEqual([
      'windows',
      'windows-embedded',
      'windows-nano-server',
      'windows-server',
      'windows-server-core',
    ]);
    expect(await find({ category: 'os', tag: 'microsoft', text: 'server' })).toEqual([
      'windows-nano-server',
      'windows-server',
      'windows-server-core',
    ]);
  });
});

describe('identifier', () => {
  it.each([
    ['pkg:docker/library/node@20.11.1', ['nodejs']],
    ['cpe:2.3:a:nodejs:node.js:20.11.1:*:*:*:*:*:*:*', ['nodejs']],
    ['pkg:docker/library/varnish@7.4', ['varnish', 'vinyl-cache']],
  ])('%s finds every product that lists it', async (identifier, products) => {
    expect(await find({ identifier })).toEqual(products);
  });

  it('combines with the other filters', async () => {
    expect(await find({ identifier: 'pkg:docker/library/node', tag: 'herodevs' })).toEqual([
      'nodejs',
    ]);
  });
});

describe('no filter', () => {
  it('lists the whole catalog by name', async () => {
    const { next_offset, notice, products, total } = await search({ limit: 500 });
    expect(total).toBe(490);
    expect(products.map(({ name }) => name)).toEqual(upstreamNames(() => true));
    expect(next_offset).toBeUndefined();
    expect(notice).toBeUndefined();
  });

  it('is what blank filters mean', async () => {
    const blank = { text: '', category: ' ', tag: '\t', identifier: '' };
    expect((await search(blank)).total).toBe(490);
  });

  it('walks in pages to the same list', async () => {
    const seen: string[] = [];
    let offset: number | undefined = 0;
    while (offset !== undefined) {
      const page: Awaited<ReturnType<typeof search>> = await search({ limit: 120, offset });
      expect(page.total).toBe(490);
      seen.push(...page.products.map(({ name }) => name));
      offset = page.next_offset;
    }
    expect(seen).toEqual(upstreamNames(() => true));
  });
});

describe('a search that finds nothing says why', () => {
  const BROWSE =
    'or browse with category or tag: lifecycle_list_reference lists both, and its topic coverage the device brands and AI model providers.';

  it.each<[string, Input, string]>([
    [
      'an unknown category',
      { category: 'nope' },
      'No category is named "nope". Call lifecycle_list_reference with topic categories.',
    ],
    [
      'an unknown tag',
      { tag: 'nope' },
      'No tag is named "nope". Call lifecycle_list_reference with topic tags.',
    ],
    [
      'one word found nowhere',
      { text: 'zzzz' },
      `No product or release contains "zzzz". Check the spelling, ${BROWSE}`,
    ],
    [
      'the name of a tag',
      { text: 'Fortinet' },
      'No product or release contains "Fortinet", but it is a tag. Send it as tag to list what it covers.',
    ],
    [
      'several words found nowhere together',
      { text: 'zzzz yyyy' },
      `No product or release contains every word of "zzzz yyyy". Use fewer words, check the spelling, ${BROWSE}`,
    ],
    [
      'a release the product does not have',
      { text: 'node 99' },
      'No product or release contains every word of "node 99". Node.js is in the catalog: send its name alone, or call lifecycle_get_product with product "nodejs" to see its releases.',
    ],
    [
      'a known product named beside an absent router',
      { text: 'OpenWrt 22.03 on TP-Link Archer C7' },
      'No product or release contains every word of "OpenWrt 22.03 on TP-Link Archer C7". OpenWrt is in the catalog: send its name alone, or call lifecycle_get_product with product "openwrt" to see its releases.',
    ],
    [
      'absent ChromeOS',
      { text: 'ChromeOS' },
      'No product or release contains "ChromeOS". Chromebooks are not in the catalog. Google publishes an update end date for each model.',
    ],
    [
      'absent Chrome OS (two words)',
      { text: 'Chrome OS 120' },
      'No product or release contains every word of "Chrome OS 120". Chromebooks are not in the catalog. Google publishes an update end date for each model.',
    ],
    [
      'absent Chromebook',
      { text: 'Acer Chromebook 314' },
      'No product or release contains every word of "Acer Chromebook 314". Chromebooks are not in the catalog. Google publishes an update end date for each model.',
    ],
    [
      'absent Google Gemini',
      { text: 'Google Gemini' },
      'No product or release contains every word of "Google Gemini". Gemini models are not in the catalog. Anthropic Claude and OpenAI models are.',
    ],
    [
      'absent gemini model ID',
      { text: 'gemini-2.5-pro' },
      'No product or release contains every word of "gemini-2.5-pro". Gemini models are not in the catalog. Anthropic Claude and OpenAI models are.',
    ],
    [
      'absent Netgear router',
      { text: 'Netgear R7000' },
      'No product or release contains every word of "Netgear R7000". Home routers are not in the catalog. MikroTik RouterOS and OpenWrt are. Check the maker\'s own support pages.',
    ],
    [
      'absent TP-Link router',
      { text: 'TP-Link Archer C7' },
      'No product or release contains every word of "TP-Link Archer C7". Home routers are not in the catalog. MikroTik RouterOS and OpenWrt are. Check the maker\'s own support pages.',
    ],
    [
      'absent TP Link router (spaced)',
      { text: 'TP Link Archer C7' },
      'No product or release contains every word of "TP Link Archer C7". Home routers are not in the catalog. MikroTik RouterOS and OpenWrt are. Check the maker\'s own support pages.',
    ],
    [
      'absent Linksys router',
      { text: 'Linksys WRT1900AC' },
      'No product or release contains every word of "Linksys WRT1900AC". Home routers are not in the catalog. MikroTik RouterOS and OpenWrt are. Check the maker\'s own support pages.',
    ],
    [
      'absent Synology DSM',
      { text: 'Synology DSM 7.2' },
      'No product or release contains every word of "Synology DSM 7.2". Not in the catalog. Check the maker\'s own support pages.',
    ],
    [
      'absent SonicOS',
      { text: 'SonicOS 7.0' },
      'No product or release contains every word of "SonicOS 7.0". Not in the catalog. Check the maker\'s own support pages.',
    ],
    [
      'absent Huawei phone',
      { text: 'Huawei P30' },
      'No product or release contains every word of "Huawei P30". Not in the catalog. Check the maker\'s own support pages.',
    ],
    [
      'absent Xiaomi phone',
      { text: 'Xiaomi 14' },
      'No product or release contains every word of "Xiaomi 14". Not in the catalog. Check the maker\'s own support pages.',
    ],
    [
      'an identifier no product lists',
      { identifier: 'pkg:npm/zzzz@1.0.0' },
      "No product lists this identifier. Search by the product's name in text.",
    ],
    [
      'text that is no identifier',
      { identifier: 'node' },
      '"node" is not a CPE or purl. Send names as text.',
    ],
    [
      'filters that only fit alone, naming the one with the fewest matches',
      { text: 'python', category: 'database' },
      'Each filter matches products, but none matches all. Drop text.',
    ],
    [
      'filters that only fit alone, when that one is the category',
      { category: 'standard', tag: 'microsoft' },
      'Each filter matches products, but none matches all. Drop category.',
    ],
    [
      'three filters of which dropping one is enough',
      // Dropping text leaves SQL Server. Dropping either of the others leaves nothing.
      { text: 'python', category: 'database', tag: 'microsoft' },
      'Each filter matches products, but none matches all. Drop text.',
    ],
    [
      'three filters of which no two fit together',
      { text: 'python', category: 'database', tag: 'mobile-phone' },
      'Each filter matches products, but none matches all. Use fewer filters.',
    ],
  ])('%s', async (_, input, notice) => {
    const result = await search(input);
    expect(result).toMatchObject({ products: [], total: 0, notice });
    expect(result).not.toHaveProperty('next_offset');
  });

  it('two unknown filters, each with its own advice', async () => {
    const { notice } = await search({ category: 'nope', tag: 'zzzz', text: 'python' });
    expect(notice?.split('\n')).toEqual([
      'No category is named "nope". Call lifecycle_list_reference with topic categories.',
      'No tag is named "zzzz". Call lifecycle_list_reference with topic tags.',
    ]);
  });

  it('and not where the page would start', async () => {
    const { notice } = await search({ category: 'nope', offset: 50 });
    expect(notice).not.toContain('offset');
  });

  it('does not interfere with non-empty searches whose text holds an absent word', async () => {
    const { data, text } = await callTool(searchProductsTool, { text: 'Gemini' });
    expect(data.products.map(({ name }) => name)).toEqual(['intel-processors']);
    expect(data.notice).toBeUndefined();
    expect(text).toContain('`intel-processors`');
  });
});

describe('the input', () => {
  it.each([
    ['text over 200 characters', { text: 'x'.repeat(201) }],
    ['an identifier over 500 characters', { identifier: 'x'.repeat(501) }],
  ])('refuses %s', async (_, input) => {
    expect((await failTool(searchProductsTool, input)).code).toBe(JsonRpcErrorCode.InvalidParams);
  });
});
