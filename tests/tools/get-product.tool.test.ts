/**
 * @fileoverview Tests for `lifecycle_get_product`: the product's facts, which cycles are listed, what
 * the caller is told about those left out, and paging. Facts are the frozen catalog's own.
 * @module tests/tools/get-product.tool.test
 */

import { JsonRpcErrorCode } from '@cyanheads/mcp-ts-core/errors';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { getProductTool } from '@/mcp-server/tools/definitions/get-product.tool.js';
import { filterCycles } from '@/services/resolver/filter-cycles.js';
import type { SnapshotService } from '@/services/snapshot/snapshot-service.js';
import { catalogBody, catalogIndex } from '../helpers/catalog.js';
import { loadSnapshotService } from '../helpers/loaded-service.js';
import { callTool, failTool } from '../helpers/tool-calls.js';

let service: SnapshotService;

beforeAll(async () => {
  service = await loadSnapshotService();
});

afterAll(() => service.stop());

type Input = Parameters<typeof callTool<typeof getProductTool>>[1];

const get = async (input: Input) => (await callTool(getProductTool, input)).data;

const names = (cycles: readonly { name: string }[] | undefined) => cycles?.map(({ name }) => name);

/** Cycle names of a product as upstream lists them, newest first. */
const upstreamCycles = (product: string) =>
  names(catalogBody().result.find(({ name }) => name === product)?.releases);

describe('a product that is found', () => {
  it('has its facts, its note, and what its phases are called', async () => {
    const { outcome, product } = await get({ product: 'Samsung Mobile' });
    expect(outcome).toBe('found');
    expect(product).toEqual({
      name: 'samsung-mobile',
      label: 'Samsung Mobile',
      aliases: ['samsungmobile'],
      category: 'device',
      tags: ['device', 'mobile-phone'],
      product_url: 'https://endoflife.date/samsung-mobile',
      release_policy_url: 'https://security.samsungmobile.com/workScope.smsb',
      calendar_url: 'https://endoflife.date/calendar/samsung-mobile.ics',
      version_command: null,
      find_version: 'Settings, About phone: the model name and Android version.',
      phase_labels: { active: 'Android Upgrades', standard: 'Security Updates', extended: null },
      note: {
        text: 'Most dates are approximate and vary by country.',
        url: 'https://endoflife.date/samsung-mobile',
      },
    });
  });

  it('has null where the catalog records nothing', async () => {
    const { product } = await get({ product: 'adonisjs' });
    expect(product).toMatchObject({ release_policy_url: null, find_version: null, note: null });
  });

  it('names the phases of a product that keeps them in other columns', async () => {
    const lambda = await get({ product: 'aws-lambda', limit: 1 });
    expect(lambda.product?.phase_labels).toEqual({
      active: null,
      standard: catalogBody().result.find(({ name }) => name === 'aws-lambda')?.labels.eoas,
      extended: catalogBody().result.find(({ name }) => name === 'aws-lambda')?.labels.eol,
    });
  });

  it('counts every cycle by status, whatever is listed', async () => {
    const counts = { supported: 1, maintenance: 2, extended_only: 5, ended: 18 };
    const inputs: Input[] = [
      { product: 'nodejs' },
      { product: 'nodejs', include_ended: true },
      { product: 'nodejs', cycle_filter: '20' },
      { product: 'nodejs', limit: 1, offset: 3 },
    ];
    for (const input of inputs) expect((await get(input)).cycle_counts).toEqual(counts);
  });

  it('has everything recorded about a cycle', async () => {
    const { cycles } = await get({ product: 'iphone', cycle_filter: '12', include_ended: true });
    expect(cycles?.find(({ name }) => name === '12')).toEqual({
      name: '12',
      label: '12',
      released: '2020-10-23',
      codename: null,
      lts: false,
      lts_from: null,
      status: 'supported',
      support: [
        {
          phase: 'standard',
          label: 'Supported',
          state: 'in_effect',
          until: null,
          date_status: 'not_published',
          days_left: null,
        },
      ],
      latest: null,
      discontinued: true,
      discontinued_from: '2023-09-12',
      custom: { supportedIosVersions: '14 - 27' },
    });
  });

  it('says that sales ended when the day is not recorded', async () => {
    const { cycles } = await get({ product: 'fairphone', include_ended: true });
    expect(cycles?.find(({ name }) => name === '4')).toMatchObject({
      discontinued: true,
      discontinued_from: null,
    });
    expect(cycles?.find(({ name }) => name === '6')).toMatchObject({
      discontinued: false,
      discontinued_from: null,
    });
  });

  it('leaves sales out where the catalog does not track them', async () => {
    const { cycles } = await get({ product: 'debian', cycle_filter: 'trixie' });
    expect(cycles?.[0]).toMatchObject({ name: '13', codename: 'Trixie', custom: null });
    expect(cycles?.[0]).not.toHaveProperty('discontinued');
    expect(cycles?.[0]).not.toHaveProperty('discontinued_from');
  });

  it('has identifiers only when asked', async () => {
    expect((await get({ product: 'nodejs' })).product).not.toHaveProperty('identifiers');
    const { product } = await get({ product: 'nodejs', include_identifiers: true });
    expect(product?.identifiers).toContainEqual({ type: 'purl', id: 'pkg:docker/library/node' });
    expect(product?.identifiers).toHaveLength(
      catalogBody().result.find(({ name }) => name === 'nodejs')?.identifiers.length ?? 0,
    );
    // Asked for and none recorded is an empty list, not an absent one.
    const phone = await get({ product: 'iphone', include_identifiers: true, limit: 1 });
    expect(phone.product?.identifiers).toEqual([]);
  });

  it.each([
    'node',
    'Node.js',
    'pkg:docker/library/node@20',
    'node:20-alpine',
    'cpe:2.3:a:nodejs:node.js:20.11.1:*:*:*:*:*:*:*',
  ])('is found as %s', async (product) => {
    expect((await get({ product, limit: 1 })).product?.name).toBe('nodejs');
  });
});

describe('the cycles listed', () => {
  it('leave out those that have ended, and say how many', async () => {
    const { cycles, notice, total } = await get({ product: 'python' });
    expect(names(cycles)).toEqual(['3.15', '3.14', '3.13', '3.12', '3.11']);
    expect(total).toBe(5);
    expect(notice).toBe(
      '18 ended cycles are not shown. Set include_ended to true to include them.',
    );
  });

  it('keep a cycle that only paid support covers', async () => {
    const { cycles } = await get({ product: 'angularjs' });
    expect(cycles?.map(({ name, status }) => [name, status])).toEqual([
      ['1.8', 'extended_only'],
      ['1.6', 'extended_only'],
      ['1.5', 'extended_only'],
    ]);
  });

  it('are all of them in upstream order with include_ended', async () => {
    const { cycles, notice, total } = await get({ product: 'python', include_ended: true });
    expect(names(cycles)).toEqual(upstreamCycles('python'));
    expect(total).toBe(23);
    expect(notice).toBeUndefined();
  });

  it.each([
    ['one word of several names', 'samsung-mobile', 's21', 4],
    ['words in any order and casing', 'samsung-mobile', 'ULTRA s21', 1],
    ['a codename', 'ubuntu', 'jammy', 1],
    ['a number, with the releases under it', 'python', '3', 16],
    ["the product's own name beside a word", 'windows', 'Windows 11 24h2', 4],
    ['a servicing channel of Windows', 'windows', 'ltsc', 7],
    ['a patch number', 'ubuntu', '22.04.3', 1],
  ])('match a filter by %s', async (_, product, cycle_filter, total) => {
    const result = await get({ product, cycle_filter, include_ended: true });
    expect(result.total).toBe(total);
    expect(result.cycles).toHaveLength(total);
    expect(result.notice).toBeUndefined();
  });

  it.each(['', '   '])('are not narrowed by the blank filter %j', async (cycle_filter) => {
    expect((await get({ product: 'python', cycle_filter, include_ended: true })).total).toBe(23);
  });
});

describe('the notice', () => {
  it('distinguishes an identified device family from its installed OS', async () => {
    const { data, text } = await callTool(getProductTool, { product: 'iPhone on iOS 17' });
    expect(data.product?.name).toBe('iphone');
    expect(data.notice).toContain('device family');
    expect(text).toContain('ios 17');
  });

  it('gives a full-history retry independent of the original version, filter and page', async () => {
    const { data, text } = await callTool(getProductTool, {
      product: 'ubuntu 22.04',
      cycle_filter: 'nonesuch',
      offset: 40,
    });
    expect(data.notice).toContain('product "ubuntu", include_ended true and offset 0');
    expect(data.notice).toContain('keep product unchanged, omit cycle_filter and set offset 0');
    const exact = await get({ product: 'ubuntu 22.04', offset: 0 });
    expect(names(exact.cycles)).toContain('22.04');
    expect(text).toContain('45 cycles');
    expect(text).toContain('next_offset');
    const input = { product: 'ubuntu', include_ended: true };
    const first = await get({ ...input, offset: 0 });
    expect(first.next_offset).toBe(25);
    const rest = await get({ ...input, offset: first.next_offset });
    expect(rest.next_offset).toBeUndefined();
    expect([...(names(first.cycles) ?? []), ...(names(rest.cycles) ?? [])]).toEqual(
      upstreamCycles('ubuntu'),
    );
  });

  it.each([
    ['gpt-4o', 'gpt-4o'],
    ['gpt-4o-2024-08-06', 'gpt-4o'],
    ['iPhone 6', '6'],
    ['python 2.7', '2.7'],
    ['node:20-alpine', '20'],
  ])(
    'returns to the named cycle of %s instead of a broader word search',
    async (product, cycle) => {
      const { data, text } = await callTool(getProductTool, {
        product,
        cycle_filter: 'nonesuch',
        offset: 40,
        limit: 1,
      });
      expect(data.notice).toContain('keep product unchanged, omit cycle_filter and set offset 0');
      expect(text).toContain('omit cycle_filter and set offset 0');
      const exact = await get({ product, offset: 0, limit: 1 });
      expect(names(exact.cycles)).toEqual([cycle]);
      expect(exact.notice).not.toContain('was not used');
    },
  );

  it.each([
    [
      'some matching cycles have ended',
      { product: 'samsung-mobile', cycle_filter: 's21' },
      '3 ended cycles are not shown. Set include_ended to true to include them.',
      1,
    ],
    [
      'every matching cycle has ended',
      { product: 'python', cycle_filter: '2' },
      '"2" matches 7 cycles, all ended. Set include_ended to true to see them.',
      0,
    ],
    [
      'every cycle has ended',
      { product: 'centos' },
      'Every cycle of CentOS has ended. Set include_ended to true to see all 4.',
      0,
    ],
    [
      'nothing matches a word',
      { product: 'python', cycle_filter: 'nope' },
      'No cycle of Python contains "nope". For all 23 cycles, send product "python", include_ended true and offset 0 without cycle_filter. Follow next_offset for more pages.',
      0,
    ],
    [
      'nothing matches several words',
      { product: 'python', cycle_filter: '3 nope' },
      'No cycle of Python contains every word of "3 nope". Drop a word. For all 23 cycles, send product "python", include_ended true and offset 0 without cycle_filter. Follow next_offset for more pages.',
      0,
    ],
    [
      'the offset is past the end',
      { product: 'python', include_ended: true, offset: 23 },
      'offset 23 is past the last of 23 cycles. Start again at offset 0.',
      0,
    ],
  ])('tells the caller that %s', async (_, input, notice, shown) => {
    const result = await get(input);
    expect(result.notice).toBe(notice);
    expect(result.cycles).toHaveLength(shown);
  });

  it.each([
    ['one release', 'python 3.12', ['3.12'], '"3.12"', 'python', 23],
    ['a release that has ended', 'python 2.7', ['2.7'], '"2.7"', 'python', 23],
    ['a release in an image tag', 'node:20-alpine', ['20'], '"20"', 'nodejs', 26],
  ])('says that a version in product was the filter: %s', async (...row) => {
    const [, product, cycles, version, name, all] = row;
    const result = await get({ product });
    expect(names(result.cycles)).toEqual(cycles);
    expect(result.total).toBe(cycles.length);
    expect(result.notice).toBe(
      `${version} in product was used as the filter. For all ${all} cycles, send product "${name}", include_ended true and offset 0 without cycle_filter. Follow next_offset for more pages.`,
    );
  });

  it.each(['PostgreSQL 14, Redis 6', 'PostgreSQL 14 and Redis 6'])(
    'quotes the version of the first product alone: %s',
    async (product) => {
      const { cycles, notice } = await get({ product });
      expect(names(cycles)).toEqual(['14']);
      expect(notice).toBe(
        '"14" in product was used as the filter. For all 33 cycles, send product "postgresql", include_ended true and offset 0 without cycle_filter. Follow next_offset for more pages.\nproduct is read as one product. These parts of it were left out: "Redis 6". Call again for every product among them.',
      );
    },
  );

  it('names a call for every cycle that does return them all', async () => {
    const { notice } = await get({ product: 'python 3.12', include_ended: true });
    expect(notice).toBe(
      '"3.12" in product was used as the filter. For all 23 cycles, send product "python", include_ended true and offset 0 without cycle_filter. Follow next_offset for more pages.',
    );
    expect((await get({ product: 'python', include_ended: true })).total).toBe(23);
  });

  it('leaves out the ended ones of several that a version in product means', async () => {
    const { cycles, notice } = await get({ product: 'windows 10' });
    expect(names(cycles)).toEqual([
      ...['10-22h2', '10-21h2-iot-lts', '10-21h2-e-lts', '10-1809-e-lts', '10-1607-e-lts'],
    ]);
    expect(notice?.split('\n')[1]).toBe(
      '23 ended cycles are not shown. Set include_ended to true to include them.',
    );
  });

  it('lists every cycle when an ambiguous version in product matches only ended ones', async () => {
    const { cycles, notice, total } = await get({ product: 'python 2' });
    expect(names(cycles)).toEqual(['2.7', '2.6', '2.5', '2.4', '2.3', '2.2', '2.1']);
    expect(total).toBe(7);
    expect(notice).toBe(
      '"2" in product was used as the filter. For all 23 cycles, send product "python", include_ended true and offset 0 without cycle_filter. Follow next_offset for more pages.',
    );
  });

  it.each<[string, string[], string | undefined, string[]]>([
    [
      'Samsung Galaxy S21',
      ['galaxy-s21-fe-5g', 'galaxy-s21-5g'],
      '2 ended cycles are not shown. Set include_ended to true to include them.',
      ['galaxy-s21-fe-5g', 'galaxy-s21-ultra-5g', 'galaxy-s21+-5g', 'galaxy-s21-5g'],
    ],
    ['Mule Runtime 4.9 Edge', ['4.9-lts', '4.9'], undefined, ['4.9-lts', '4.9']],
    [
      'SQL Server 2016 SP2',
      ['13.0-sp3-acp', '13.0-sp3', '13.0-sp2'],
      '2 ended cycles are not shown. Set include_ended to true to include them.',
      ['13.0-sp3-acp', '13.0-sp3', '13.0-sp2', '13.0-sp1', '13.0'],
    ],
    [
      'Internet Explorer 11',
      ['11', '11-ltsb', '11-ltsc', '11-server', '11-embedded'],
      undefined,
      ['11', '11-ltsb', '11-ltsc', '11-server', '11-embedded'],
    ],
    [
      'SQL Server 2012 SP1',
      ['11.0-sp1'],
      '4 ended cycles are not shown. Set include_ended to true to include them.',
      ['11.0-sp4', '11.0-sp3', '11.0-sp2', '11.0-sp1', '11.0'],
    ],
  ])(
    'keeps a matched ended cycle beside non-ended alternatives: %s',
    async (product, expected, omittedLine, allMatching) => {
      const { data, text } = await callTool(getProductTool, { product });
      expect(names(data.cycles)).toEqual(expected);
      expect(data.total).toBe(expected.length);
      for (const cycle of expected) expect(text).toContain(`\`${cycle}\``);
      const lines = data.notice?.split('\n') ?? [];
      expect(lines[1]).toBe(omittedLine);
      if (omittedLine) expect(text).toContain(omittedLine);

      const withEnded = await get({ product, include_ended: true });
      expect(names(withEnded.cycles)).toEqual(allMatching);
      expect(withEnded.total).toBe(allMatching.length);
      expect(withEnded.notice?.split('\n')).toHaveLength(1);
    },
  );

  it.each([
    [
      'fits none',
      { product: 'python 9.9' },
      '"9.9" was not used to pick a cycle. Check it with lifecycle_check_versions.',
    ],
    [
      'gives way to cycle_filter',
      { product: 'python 2.7', cycle_filter: '3' },
      '"2.7" was not used to pick a cycle. For release "2.7", keep product unchanged, omit cycle_filter and set offset 0. Follow next_offset if needed, or check it with lifecycle_check_versions.',
    ],
    [
      'names a model and gives way to cycle_filter',
      { product: 'iPhone 6', cycle_filter: 'pro' },
      '"6" was not used to pick a cycle. For model "6", keep product unchanged, omit cycle_filter and set offset 0. Follow next_offset if needed, or check it with lifecycle_check_versions.',
    ],
  ])('says that a version in product went unused when it %s', async (_, input, unused) => {
    const { notice = '', outcome } = await get(input);
    expect(outcome).toBe('found');
    expect(notice.split('\n')[0]).toBe(unused);
  });

  it.each(catalogIndex().products.map((product) => [product.name, product] as const))(
    'gives advice that works: every cycle of %s is found by its own name',
    (_, product) => {
      const lost = product.cycles.filter(
        (cycle) => !filterCycles(catalogIndex(), product, cycle.name).includes(cycle),
      );
      expect(lost.map(({ name }) => name)).toEqual([]);
    },
  );
});

describe('a text that lists several products', () => {
  it.each([
    ['nginx, Redis 6 and Adobe Reader', 'found', '"Redis 6", "Adobe Reader"'],
    ['Zoom 5, Redis 6', 'product_not_found', '"Redis 6"'],
  ])('is read as the first, and names the rest: %s', async (product, outcome, parts) => {
    const { data, text } = await callTool(getProductTool, { product });
    expect(data.outcome).toBe(outcome);
    const notice = `product is read as one product. These parts of it were left out: ${parts}. Call again for every product among them.`;
    expect(data.notice).toContain(notice);
    expect(text).toContain('Redis 6');
  });
});

describe('a product that is not found', () => {
  it('has the products that share the name', async () => {
    const result = await get({ product: 'Proxmox' });
    expect(result.outcome).toBe('ambiguous_product');
    expect(result.product_candidates?.map(({ product }) => product)).toEqual([
      'proxmox-backup-server',
      'proxmox-datacenter-manager',
      'proxmox-mail-gateway',
      'proxmox-ve',
    ]);
    expect(result.guidance).toContain('product_candidates');
    for (const field of ['product', 'cycles', 'cycle_counts', 'total', 'next_offset', 'notice']) {
      expect(result).not.toHaveProperty(field);
    }
  });

  it('has the closest product', async () => {
    expect(await get({ product: 'OnePlus Nord 3' })).toMatchObject({
      outcome: 'product_not_found',
      product_candidates: [{ product: 'oneplus', label: 'OnePlus' }],
    });
  });

  it('has only guidance when nothing is close', async () => {
    const result = await get({ product: 'Zoom' });
    expect(result.outcome).toBe('product_not_found');
    expect(result).not.toHaveProperty('product_candidates');
    expect(result.guidance).toContain('lifecycle_search_products');
    expect(result.checked_on).toBe('2026-12-22');
  });

  it.each([
    [
      'Chrome OS 120',
      'Chromebooks are not in the catalog. Google publishes an update end date for each model.',
    ],
    [
      'Chrome OS',
      'Chromebooks are not in the catalog. Google publishes an update end date for each model.',
    ],
    [
      'Google Gemini',
      'Gemini models are not in the catalog. Anthropic Claude and OpenAI models are.',
    ],
    [
      'TP-Link Archer C7',
      "Home routers are not in the catalog. MikroTik RouterOS and OpenWrt are. Check the maker's own support pages.",
    ],
    ['Synology DSM 7.2', "Not in the catalog. Check the maker's own support pages."],
  ])(
    'uses absent-catalog guidance without product_candidates for %s',
    async (product, guidance) => {
      const { data, text } = await callTool(getProductTool, { product });
      expect(data.outcome).toBe('product_not_found');
      expect(data).not.toHaveProperty('product_candidates');
      expect(data.guidance).toBe(guidance);
      expect(text).toContain(guidance);
      expect(text).not.toContain('Product candidates');
    },
  );

  it('does not read an absent word from a left-over product in a list', async () => {
    const { data } = await callTool(getProductTool, { product: 'Zoom 5, Chromebook' });
    expect(data.outcome).toBe('product_not_found');
    expect(data.guidance).toContain('lifecycle_search_products');
    expect(data.notice).toContain('"Chromebook"');
  });
});

describe('paging', () => {
  it('walks the longest product without losing or repeating a cycle', async () => {
    const seen: string[] = [];
    let offset: number | undefined = 0;
    let calls = 0;
    while (offset !== undefined) {
      const page: Awaited<ReturnType<typeof get>> = await get({
        product: 'samsung-mobile',
        include_ended: true,
        limit: 100,
        offset,
      });
      calls += 1;
      expect(page.total).toBe(448);
      seen.push(...(names(page.cycles) ?? []));
      offset = page.next_offset;
    }
    expect(calls).toBe(5);
    expect(seen).toEqual(upstreamCycles('samsung-mobile'));
  });

  it('starts with 25 and says where the next page is', async () => {
    const page = await get({ product: 'samsung-mobile', include_ended: true });
    expect(page.cycles).toHaveLength(25);
    expect(page.next_offset).toBe(25);
  });

  it('has no next page after a page that ends at the last cycle', async () => {
    const page = await get({ product: 'python', include_ended: true, limit: 3, offset: 20 });
    expect(names(page.cycles)).toEqual(['2.3', '2.2', '2.1']);
    expect(page).not.toHaveProperty('next_offset');
  });
});

describe('the input', () => {
  it.each([
    ['a missing product', {}],
    ['a blank product', { product: '  ' }],
    ['a product over 300 characters', { product: 'x'.repeat(301) }],
    ['a filter over 100 characters', { product: 'python', cycle_filter: 'x'.repeat(101) }],
  ])('refuses %s', async (_, input) => {
    expect((await failTool(getProductTool, input)).code).toBe(JsonRpcErrorCode.InvalidParams);
  });
});
