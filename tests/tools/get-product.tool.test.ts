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
      'No cycle of Python contains "nope". To see them, omit cycle_filter to list all 23.',
      0,
    ],
    [
      'nothing matches several words',
      { product: 'python', cycle_filter: '3 nope' },
      'No cycle of Python contains every word of "3 nope". Drop a word, or omit cycle_filter to list all 23.',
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
    [
      'means one release',
      'python 3.12',
      '"3.12" was not used to pick a cycle. Send cycle_filter "3.12" for that release, or check it with lifecycle_check_versions.',
    ],
    [
      'means a release that has ended',
      'python 2.7',
      '"2.7" was not used to pick a cycle. Send cycle_filter "2.7" and include_ended true for that release, or check it with lifecycle_check_versions.',
    ],
    [
      'means a model that has ended',
      'iPhone 6',
      '"6" was not used to pick a cycle. Send cycle_filter "6" and include_ended true for that model, or check it with lifecycle_check_versions.',
    ],
    [
      'fits several releases',
      'python 3',
      '"3" was not used to pick a cycle. Check it with lifecycle_check_versions.',
    ],
    [
      'fits none',
      'python 9.9',
      '"9.9" was not used to pick a cycle. Check it with lifecycle_check_versions.',
    ],
  ])('says that a version in product went unused when it %s', async (_, product, unused) => {
    const { notice = '', outcome } = await get({ product });
    expect(outcome).toBe('found');
    // The cycles left out are reported as well, on a line of their own.
    expect(notice.split('\n')).toEqual([unused, expect.stringMatching(/ended cycles are not/)]);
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
