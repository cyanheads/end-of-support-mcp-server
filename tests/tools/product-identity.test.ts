/**
 * @fileoverview Product and model identity across checks, filters and calendar scope.
 * @module tests/tools/product-identity.test
 */

import { afterAll, beforeAll, expect, it } from 'vitest';
import { checkVersionsTool } from '@/mcp-server/tools/definitions/check-versions.tool.js';
import { getProductTool } from '@/mcp-server/tools/definitions/get-product.tool.js';
import { listExpiringTool } from '@/mcp-server/tools/definitions/list-expiring.tool.js';
import { searchProductsTool } from '@/mcp-server/tools/definitions/search-products.tool.js';
import type { SnapshotService } from '@/services/snapshot/snapshot-service.js';
import { loadSnapshotService } from '../helpers/loaded-service.js';
import { outline } from '../helpers/resolution.js';
import { callTool } from '../helpers/tool-calls.js';

let service: SnapshotService;
beforeAll(async () => {
  service = await loadSnapshotService();
});
afterAll(() => service.stop());

const models = 'openai-api-models';
const shared = 'text-moderation-007';
const owners = ['text-moderation-latest', 'text-moderation-stable'];

it('preserves names and aliases that also identify a vendor, family or another cycle', () => {
  for (const [text, product] of [
    ['nvidia', 'nvidia'],
    ['Amazon tablet', 'kindle'],
    ['Amazon Linux 2', 'amazon-linux'],
    ['Google Pixel 8', 'pixel'],
    ['Apple iOS 17', 'ios'],
    ['Google Android 14', 'android'],
    ['Nokia', 'nokia'],
    ['Fairphone 5', 'fairphone'],
    ['OnePlus 12', 'oneplus'],
  ] as const)
    expect(outline(text).product).toBe(product);
  expect(outline('Amazon 2023').closest).toEqual(['amazon-linux']);
  expect(outline('Apple', 'iPhone 15').cycle).toBe('15');
  expect(outline('Amazon', 'Paperwhite').product).toBe('kindle');
  expect(outline('iPhone 17').cycle).toBe('17');
  expect(outline('iPhone 11 iOS 17')).toMatchObject({ cycle: '11', host: 'ios 17' });
  expect(outline('gpt-live-1.1').cycle).toBe('gpt-live-1.1');
  expect(outline('gpt-4o-2024-08-07').outcome).toBe('product_not_found');
  expect(outline('python:django >=3.2').outcome).toBe('ambiguous_cycle');
});

it('preserves broad family filtering before exact alias lookup', async () => {
  for (const [cycle_filter, total] of [
    ['gpt-5.1-codex', 3],
    ['sora-2', 2],
    ['gpt-5.4', 4],
    ['gpt-4o', 6],
  ] as const) {
    const { data } = await callTool(getProductTool, {
      product: models,
      cycle_filter,
      include_ended: true,
    });
    expect(data.total).toBe(total);
  }
});

it('directs large vendor misses to the catalog tag on each surface', async () => {
  const products = ['Amazon', 'AWS', 'Google', 'Microsoft', 'Microsoft 99'];
  const check = await callTool(checkVersionsTool, {
    items: products.map((product) => ({ product })),
  });
  const get = await callTool(getProductTool, { product: 'Amazon' });
  const list = await callTool(listExpiringTool, { products });
  expect(check.data.results.map((r) => r.outcome)).toEqual(products.map(() => 'product_not_found'));
  expect(get.data.outcome).toBe('product_not_found');
  expect(list.data.unresolved_products).toHaveLength(products.length);
  for (const advice of [
    check.data.results[1]?.guidance,
    get.data.guidance,
    list.data.unresolved_products?.[1]?.guidance,
    check.text,
    get.text,
    list.text,
  ]) {
    expect(advice).toContain('amazon');
    expect(advice).toContain('21 products');
  }
});

it('keeps all plausible products for a bare vendor and release', () => {
  expect(Object.keys(outline('Apple').candidates ?? {})).toHaveLength(10);
  expect(Object.keys(outline('Stormshield').candidates ?? {})).toHaveLength(3);
  for (const [brand, number, count] of [
    ['Amazon', '2', 9],
    ['Apple', '15', 5],
    ['Google', '8', 4],
  ] as const) {
    const named = outline(brand, number);
    expect(named.outcome).toBe('ambiguous_product');
    expect(Object.keys(named.candidates ?? {})).toHaveLength(count);
    expect(outline(`${brand} ${number}`)).toEqual(named);
  }
});

it('keeps every owner of a shared model ID', async () => {
  const check = await callTool(checkVersionsTool, {
    items: [{ product: shared }, { product: models, version: shared }],
  });
  expect(check.data.results.map((r) => r.outcome)).toEqual(['ambiguous_cycle', 'ambiguous_cycle']);
  const get = await callTool(getProductTool, { product: shared, include_ended: true });
  const list = await callTool(listExpiringTool, { products: [shared] });
  expect(get.data.cycles?.map((c) => c.name)).toEqual(owners);
  expect(list.data.scope?.[0]?.cycles).toEqual(owners);
  for (const owner of owners)
    for (const { text } of [check, get, list]) expect(text).toContain(owner);
});

it('uses exact aliases only after word matching and before filtering and paging', async () => {
  for (const [alias, names] of [
    [shared, owners],
    ['gpt-4o-2024-08-06', ['gpt-4o']],
    ['gpt-4.1-mini-2025-04-14', ['gpt-4.1-mini']],
  ] as const) {
    const search = await callTool(searchProductsTool, { text: alias });
    const get = await callTool(getProductTool, {
      product: models,
      cycle_filter: alias,
      include_ended: true,
    });
    expect(search.data.products[0]?.matched_cycles?.names).toEqual(names);
    expect(get.data.cycles?.map((c) => c.name)).toEqual(names);
    for (const name of names) for (const { text } of [search, get]) expect(text).toContain(name);
  }
  const input = { product: models, cycle_filter: shared };
  expect((await callTool(getProductTool, input)).data.total).toBe(0);
  const past = await callTool(getProductTool, { ...input, include_ended: true, offset: 2 });
  expect(past.data).toMatchObject({ cycles: [], total: 2 });
  expect((await callTool(searchProductsTool, { text: shared, category: 'os' })).data.total).toBe(0);
  expect((await callTool(searchProductsTool, { text: 'gpt-4o-2024-08-07' })).data.total).toBe(0);
});

it('reads the phrase after indexed Repology names independently of version', async () => {
  const product = 'python:django 3.2.25';
  for (const [text, name, cycle] of [
    [product, 'django', '3.2'],
    ['PHP:Symfony 7.4.1', 'symfony', '7.4'],
    ['ruby:rails 6.1.7', 'rails', '6.1'],
    ['js:express 4.22.3', 'express', '4'],
    ['go:gorilla-mux 1.8.1', 'gorilla', '1'],
    ['go:gorilla-mux v1.8.1', 'gorilla', '1'],
    ['python:django\t3.2 LTS', 'django', '3.2'],
  ] as const)
    expect(outline(text)).toMatchObject({ outcome: 'matched', product: name, cycle });
  expect(outline(product, '4.2').cycles?.toSorted()).toEqual(['3.2', '4.2']);
  expect(outline('python:django exporter 3.2').outcome).toBe('product_not_found');
  expect(outline('python:django 3.2.25 on Debian 11')).toMatchObject({
    product: 'django',
    cycle: '3.2',
    host: 'debian 11',
  });
  const check = await callTool(checkVersionsTool, { items: [{ product }] });
  const get = await callTool(getProductTool, { product });
  const list = await callTool(listExpiringTool, { products: [product] });
  expect(check.data.results[0]).toMatchObject({ product: 'django', cycle: { name: '3.2' } });
  expect(get.data.cycles?.map((c) => c.name)).toEqual(['3.2']);
  expect(list.data.scope?.[0]?.cycles).toEqual(['3.2']);
  for (const { text } of [check, get, list]) expect(text).toContain('3.2');
});

it.each([
  ['iPhone', 'iOS', '17'],
  ['iPad', 'iPadOS', '18'],
  ['Apple Watch', 'watchOS', '10'],
  ['Pixel', 'Android', '14'],
])('keeps the named OS beside %s without selecting a model', async (product, os, number) => {
  const version = `${os} ${number}`;
  const check = await callTool(checkVersionsTool, {
    items: [{ product, version }, { product: `${product} ${version}` }],
  });
  for (const result of check.data.results) {
    expect(result.outcome).toBe('version_needed');
    expect(result.related).toMatchObject([
      { relation: 'installed_on', product: os.toLowerCase(), cycle: { name: number } },
    ]);
    expect(result.guidance).toContain(os.toLowerCase());
  }
  expect(check.text).toContain('installed_on');
});

it('leaves unresolved releases and ambiguous brands unresolved', () => {
  expect(outline('iPhone iOS 999').host).toBeUndefined();
  expect(outline('iPhone', 'iOS 999').host).toBeUndefined();
  expect(outline('Samsung Android 14').host).toBeUndefined();
  expect(outline('iPhone11,2', 'iOS 17').outcome).toBe('cycle_not_found');
});

it.each([
  ['iPhone', 'iOS 17.4.1', 'ios 17'],
  ['iPhone', 'iOS 17 beta 2', 'ios 17'],
  ['iPad', 'iOS 12', 'ios 12'],
  ['iPad', 'iPadOS 18', 'ipados 18'],
  ['Surface', 'Windows 10 Home 22H2', 'windows 10-22h2'],
  ['Surface', 'Windows 11 Pro 24H2', 'windows 11-24h2-w'],
  ['Surface', 'Windows 11 Enterprise 23H2 (build 22631)', 'windows 11-23h2-e'],
  ['Surface Laptop 5', 'Windows 11 Pro 10.0.22631', 'windows 11-23h2-w'],
  ['Surface Laptop 5', 'Windows 11 Pro 10.0.22631.4169', 'windows 11-23h2-w'],
  ['Surface Laptop 5', 'Windows 11 Pro 23H2 22631', 'windows 11-23h2-w'],
  ['Surface Laptop 5', 'Windows 11 Pro 10.0.22631 (23H2)', 'windows 11-23h2-w'],
  ['Raspberry Pi', 'Debian 11 (bullseye)', 'debian 11'],
  ['iPhone', 'iOS 17 (build 21A329)', 'ios 17'],
  ['iPhone', 'iOS 17.4.1 (21E236)', 'ios 17'],
  ['iPhone', 'iOS 17.5.1 21F90', 'ios 17'],
  ['iPhone 12', 'iOS 17.5.1 21F90', 'ios 17'],
  ['iPad Air 5', 'iPadOS 17.5.1 21F90', 'ipados 17'],
  ['Apple Watch Series 9', 'watchOS 10.5 21T576', 'watchos 10'],
  ['Galaxy S23', 'Android 13 (One UI 5.1)', 'android 13'],
  ['Galaxy S23', 'Android 13 One UI 5.1', 'android 13'],
  ['Galaxy S23', 'Android 13, One UI 5.1', 'android 13'],
  ['Galaxy A54', 'Android 14 (One UI Core 6.0)', 'android 14'],
  ['Galaxy Tab S9', 'Android 14 (One UI 6.1)', 'android 14'],
  ['OnePlus 11', 'Android 14 (OxygenOS 14.0)', 'android 14'],
  ['Pixel', 'Android 14 (Upside Down Cake)', 'android 14'],
  ['iPhone', 'iOS 17, Redis 6', 'ios 17'],
  ['Pixel', 'Android 14', 'android 14'],
])('keeps a single %s release %s across input forms', (device, release, host) => {
  expect(outline(`${device} ${release}`).host).toBe(host);
  expect(outline(device, release).host).toBe(host);
  expect(outline(`${device} on ${release}`).host).toBe(host);
});

it.each([
  ...[
    '17 or 18',
    '17 / 18',
    '17 / iOS 18',
    '17 and 18',
    '17 | 18',
    '17-18',
    '17, 18',
    '17 through 18',
    '17+',
    '17 18',
    '>= 17',
    '≥ 17',
    '17.1 or 17.2',
    '17 and Android 14',
    '17/18',
    '17 to 18',
    '17 - 18',
    '17, iOS 18',
    '17.x',
    '17 || 18',
  ].map((versions) => ['iPhone', `iOS ${versions}`]),
  ['iPhone', 'Windows 10 Home 22H2'],
  ['Pixel', 'iOS 17'],
  ['Apple Watch', 'Android 14'],
  ['Surface', 'Windows 10 Home 22H2 or 11'],
  ['Surface', 'Windows 10 Home 22H2 - 11'],
  ['Surface', 'Windows 10 Home 22H2 21H2'],
  ['Surface Laptop 5', 'Windows 11 Pro 10.0.22631 10.0.26100'],
  ['Surface Laptop 5', 'Windows 11 Pro 23H2 24H2'],
  ['iPhone', 'iOS 17 iOS 18'],
  ['iPhone', 'iOS 17 on iOS 18'],
  ['iPhone 12', 'iOS >= 17'],
  ['iPhone 12', 'iOS ≥ 17'],
  ['iPhone 11', 'Windows 10 Home 22H2'],
  ['Pixel 7', 'iOS 17'],
  ['Galaxy S23', 'Android 13 (Android 14)'],
  ['Galaxy S23', 'Android 13 (iOS 17)'],
  ['Galaxy S23', 'iOS 17.5.1 21F90'],
])('never confirms an incompatible or ambiguous system for %s with %s', (device, release) => {
  expect(outline(`${device} ${release}`).host).toBeUndefined();
  expect(outline(device, release).host).toBeUndefined();
  expect(outline(`${device} on ${release}`).host).toBeUndefined();
});

it.each([
  ['iPhone 12', 'iOS >= 17', 'iphone', '12'],
  ['iPhone 12', 'iOS ≥ 17', 'iphone', '12'],
  ['iPhone 12', 'iOS 17-18', 'iphone', '12'],
  ['iPhone 12', 'iOS 17+', 'iphone', '12'],
  ['iPhone 12', 'iOS 17/18', 'iphone', '12'],
  ['iPhone 12', 'iOS 17 (max 18)', 'iphone', '12'],
  ['Galaxy S23', 'Android >= 13', 'samsung-mobile', 'galaxy-s23'],
  ['Galaxy S23', 'Android ≥ 13', 'samsung-mobile', 'galaxy-s23'],
  ['Surface Laptop 5', 'Windows >= 11', 'surface', 'laptop-5'],
  ['Surface Laptop 5', 'Windows ≥ 11', 'surface', 'laptop-5'],
])(
  'still matches device %s while withholding OS range/limit %s',
  (device, release, product, cycle) => {
    for (const found of [outline(`${device} ${release}`), outline(device, release)]) {
      expect(found).toMatchObject({ outcome: 'matched', product, cycle });
      expect(found.host).toBeUndefined();
    }
  },
);

it('withholds unsupported installation claims across tools', async () => {
  expect(outline('iPhone iOS 17', 'iOS 18').host).toBeUndefined();
  expect(outline('Raspberry Pi on Debian bullseye').host).toBe('debian 11');
  const product = 'iPhone iOS 17 or 18';
  const check = await callTool(checkVersionsTool, {
    items: [{ product }, { product: 'Pixel', version: 'iOS 17' }],
  });
  for (const result of check.data.results) expect(result.related).toBeUndefined();
  expect(check.text).not.toContain('installed_on');
  const get = await callTool(getProductTool, { product, include_ended: true });
  const list = await callTool(listExpiringTool, { products: [product, 'Redis 6'] });
  expect(get.data.notice).toBeUndefined();
  expect(list.data.scope?.some((item) => item.input === 'Redis 6')).toBe(true);
  expect(list.text).not.toContain('Apple iOS 17');
});
