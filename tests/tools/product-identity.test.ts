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

function deviceInputForms(device: string, system: string) {
  return [
    outline(device, system),
    outline(`${device} ${system}`),
    outline(`${device} on ${system}`),
  ];
}

it.each([
  ['iPhone', 'iOS 17.4.1', 'ios 17'],
  ['iPhone', 'iOS 17 beta 2', 'ios 17'],
  ['iPad', 'iOS 12', 'ios 12'],
  ['iPad', 'iPadOS 18', 'ipados 18'],
  ['Surface', 'Windows 10 Home 22H2', 'windows 10-22h2'],
  ['Surface', 'Windows 11 Pro 24H2', 'windows 11-24h2-w'],
  ['Surface Laptop 5', 'Windows 11 24H2', 'windows'],
  ['Surface Pro 7', 'Windows 10 2019', 'windows'],
  ['Surface Pro 8', 'Windows 11 Enterprise LTSC 2024, build 26100', 'windows 11-24h2-e-lts'],
  [
    'Surface Pro 8',
    'Windows 11 Enterprise LTSC 2024, OS Build: 10.0.26100.10',
    'windows 11-24h2-e-lts',
  ],
  ['Galaxy S22', 'Android 12, build SP1A.210812.016', 'android 12'],
  ['Galaxy S23', 'Android 13, build ID: TP1A.220624.014.A1', 'android 13'],
  ['Galaxy S22', 'Android 12 (SDK 31)', 'android 12'],
  ['Galaxy S23', 'Android 13, SDK level 33', 'android 13'],
  ['iPhone 13', 'iOS 15 Safari 15.1', 'ios 15'],
  ['iPhone 13', 'iOS 15, storage 128 GB', 'ios 15'],
  ['iPhone 13', 'iOS 15, memory 6 GiB', 'ios 15'],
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
  ['Galaxy S23', 'Android 13 One UI version 5.1', 'android 13'],
  ['Galaxy S23', 'Android 13 Tiramisu (One UI 5.1)', 'android 13'],
  ['Galaxy S23', 'Android 13 security patch level 2024-01-01', 'android 13'],
  ['Galaxy S23', 'Android 13 (One UI 5.1) API 33', 'android 13'],
  ['Galaxy S23', 'Android 13, One UI 5.1', 'android 13'],
  ['Galaxy A54', 'Android 14 (One UI Core 6.0)', 'android 14'],
  ['Galaxy Tab S9', 'Android 14 (One UI 6.1)', 'android 14'],
  ['OnePlus 11', 'Android 14 (OxygenOS 14.0)', 'android 14'],
  ['Pixel', 'Android 14 (Upside Down Cake)', 'android 14'],
  ['iPhone', 'iOS 17, Redis 6', 'ios 17'],
  ['iPhone 12', 'iOS 17, BIND 9 9.21', 'ios 17'],
  ['iPhone 12', 'iOS 17, AWS Lambda nodejs22.x', 'ios 17'],
  ['iPhone 12', 'iOS 17, Veeam Backup & Replication 13', 'ios 17'],
  ['iPhone 12', 'iOS 17, Veeam Backup for Microsoft 365 8', 'ios 17'],
  ['Pixel', 'Android 14', 'android 14'],
])('keeps a single %s release %s across input forms', (device, release, host) => {
  for (const result of deviceInputForms(device, release)) expect(result.host).toBe(host);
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
  for (const result of deviceInputForms(device, release)) expect(result.host).toBeUndefined();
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

it('keeps a declared OS alongside numbered details and flags a separate product', async () => {
  const check = await callTool(checkVersionsTool, {
    items: [
      { product: 'iPhone 12', version: 'iOS 17, Redis 6' },
      { product: 'Galaxy S23', version: 'Android 13 API level 33' },
      { product: 'Galaxy S23 Android 13 (One UI 5.1)' },
    ],
  });
  expect(
    check.data.results.map(
      (row) => row.related?.find((r) => r.relation === 'installed_on')?.cycle?.name,
    ),
  ).toEqual(['17', '13', '13']);
  expect(check.data.notice).toContain('Redis 6');
  expect(check.text).toContain('Redis 6');
  expect(check.text).toContain('installed_on: `android`');
});

it.each([
  ['10 Enterprise LTSB 2015', '10-1507-e-lts'],
  ['10 Enterprise 2016 LTSB', '10-1607-e-lts'],
  ['10 Enterprise LTSC 2019', '10-1809-e-lts'],
  ['10 2019 Enterprise LTSC', '10-1809-e-lts'],
  ['10 Enterprise LTSC 2021', '10-21h2-e-lts'],
  ['10 IoT Enterprise LTSC 2021', '10-21h2-iot-lts'],
  ['11 Enterprise LTSC (2024)', '11-24h2-e-lts'],
  ['11 Enterprise LTSC 2024 build 26100', '11-24h2-e-lts'],
  ['11 IoT Enterprise LTSC 2024', '11-24h2-iot-lts'],
])('confirms the servicing year of Windows %s on a named device', (edition, cycle) => {
  for (const result of deviceInputForms('Surface Laptop 5', `Windows ${edition}`)) {
    expect(result).toMatchObject({
      outcome: 'matched',
      cycle: 'laptop-5',
      host: `windows ${cycle}`,
    });
  }
});

it('reports the matching LTSC edition on both surfaces', async () => {
  const check = await callTool(checkVersionsTool, {
    items: [{ product: 'Surface Laptop 5 Windows 11 Enterprise LTSC 2024' }],
  });
  expect(check.data.results[0]?.related).toMatchObject([
    { relation: 'installed_on', product: 'windows', cycle: { name: '11-24h2-e-lts' } },
  ]);
  expect(check.text).toContain('installed_on: `windows` (Microsoft Windows) · `11-24h2-e-lts`');
});

it.each([
  ['Surface Laptop 5', 'laptop-5', 'Windows 11 Enterprise LTSC 2021'],
  ['Surface Laptop 5', 'laptop-5', 'Windows 11 Enterprise LTSC 2024 2021'],
  ['Surface Laptop 5', 'laptop-5', 'Windows 11 Enterprise LTSC 2024 build 22631'],
  ['Surface Laptop 5', 'laptop-5', 'Windows 11 Pro LTSC 2024'],
  ['Surface Laptop 5', 'laptop-5', 'Windows 10 now 11'],
  ['Surface Pro 8', 'pro-8', 'Windows 11 Enterprise LTSC 2024, build 22631'],
  ['Surface Pro 8', 'pro-8', 'Windows 11 Enterprise LTSC 2024, OS Build: 10.0.22631.10'],
  ['Surface Pro 8', 'pro-8', 'Windows 11 Enterprise LTSC 2024 build 26100, build 22631'],
  ['Galaxy S23', 'galaxy-s23', 'Android 13 One UI 5.1 now-14'],
  ['Galaxy S23', 'galaxy-s23', 'Android 13, build TP1A.220624.014 now 14'],
  ['iPhone 13', '13', 'iOS 15 now-17'],
  ['iPhone 13', '13', 'iOS 15 now17'],
  ['iPhone 13', '13', 'iOS 15, storage 128 GB now 17'],
  ['Surface Laptop 5', 'laptop-5', 'Windows 11 24H2 now 10'],
  ['iPhone 12', '12', 'iOS 14 (now 17.5)'],
  ['iPhone 12', '12', 'iOS 14 (now:17.5)'],
  ['iPhone 12', '12', 'iOS 14(now:17.5)'],
  ['iPhone 12', '12', 'iOS 14 (now v.17.5)'],
  ['iPhone 12', '12', 'iOS 14, now:17.5'],
  ['iPhone 12', '12', 'iOS 14, (iOS 17)'],
  ['iPhone 12', '12', 'iOS 14.1, current 18.1'],
  ['iPhone 12', '12', 'iOS 14.1, Redis 7 now 18.1'],
  ['iPhone 12', '12', 'iOS 14 (unrecognized v17.5)'],
  ['Galaxy S23', 'galaxy-s23', 'Android 13 (One UI 5.1 now 14)'],
  ['Galaxy S23', 'galaxy-s23', 'Android 13, One UI 5.1 now 14'],
])('keeps %s without confirming conflicting OS text %s %s', (device, cycle, system) => {
  for (const result of deviceInputForms(device, system)) {
    expect(result).toMatchObject({ outcome: 'matched', cycle });
    expect(result.host).toBeUndefined();
  }
});

it('keeps device capabilities and the unchecked OS when the installed release is unclear', async () => {
  const check = await callTool(checkVersionsTool, {
    items: [
      { product: 'iPhone 12', version: 'iOS 14 (now 17.5)' },
      { product: 'Raspberry Pi 4', version: 'Ubuntu 20.04 now 22.04' },
    ],
  });
  expect(check.data.results[0]).toMatchObject({
    outcome: 'matched',
    cycle: { name: '12' },
    related: [{ relation: 'runs_os', product: 'ios' }],
  });
  expect(check.data.results[1]).toMatchObject({
    outcome: 'ambiguous_cycle',
    product: 'raspberry-pi',
  });
  expect(check.data.results[1]?.related).toBeUndefined();
  expect(check.text).toContain('runs_os: `ios`');
  expect(check.text).not.toContain('installed_on:');
  for (const detail of ['iOS 14 (now 17.5)', 'Ubuntu 20.04 now 22.04']) {
    expect(check.data.notice).toContain(detail);
  }
  expect(check.text).toContain('not checked');
});

it('keeps API and build details out of the unchecked list without losing other products', async () => {
  const { data, text } = await callTool(checkVersionsTool, {
    items: [
      { product: 'Galaxy S23', version: 'Android 13, API level 33, Redis 7' },
      { product: 'Galaxy S22', version: 'Android 12, Build SP1A.210812.016' },
      { product: 'Surface Pro 8', version: 'Windows 11 Enterprise LTSC 2024, build 22631' },
    ],
  });
  expect(data.results[0]?.related?.[0]?.cycle?.name).toBe('13');
  expect(data.results[1]?.related?.[0]?.cycle?.name).toBe('12');
  expect(data.results[2]).toMatchObject({ outcome: 'matched', cycle: { name: 'pro-8' } });
  expect(data.results[2]?.related).toBeUndefined();
  expect(data.notice).not.toContain('API level');
  expect(data.notice).not.toContain('SP1A');
  expect(data.notice).toContain('Redis 7');
  expect(text).toContain('installed_on: `android`');
  expect(text).not.toContain('installed_on: `windows`');
  expect(text).toContain('not checked');
});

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

it('pins pre-change device OS detail confirmation and separate-product notice', async () => {
  const { data, text } = await callTool(checkVersionsTool, {
    items: [
      { product: 'Surface Pro 9', version: 'Windows 11 Pro 23H2, Office 2019' },
      { product: 'Surface Pro 9 Windows 11 Pro 23H2, Office 2019' },
    ],
  });
  for (const row of data.results) {
    expect(row.related).toContainEqual(
      expect.objectContaining({
        relation: 'installed_on',
        product: 'windows',
        cycle: expect.objectContaining({ name: '11-23h2-w' }),
      }),
    );
  }
  expect(data.notice).toContain('Office 2019');
  expect(text).toContain('Office 2019');
  expect(text).toContain('installed_on: `windows`');
});

it('resolves CentOS Stream spellings across checks, hosts, purl distro, get_product, and list_expiring', async () => {
  const check = await callTool(checkVersionsTool, {
    items: [
      { product: 'centos8-stream' },
      { product: 'CentOS-8-Stream' },
      { product: 'CentOS 8 (Stream)' },
      { product: 'centos9-stream' },
      { product: 'centos-stream9' },
      { product: 'centos', version: '8 (Stream)' },
      { product: 'PostgreSQL 13 on centos8-stream' },
      { product: 'PostgreSQL 13 on CentOS 8 (Stream)' },
      { product: 'pkg:rpm/centos/openssl@1.1.1k-7.el8?distro=centos8-stream' },
      { product: 'centos:8_stream' },
    ],
  });
  for (const [i, cycle] of [
    [0, '8'],
    [1, '8'],
    [2, '8'],
    [3, '9'],
    [4, '9'],
    [5, '8'],
    [9, '8'],
  ] as const) {
    expect(check.data.results[i], `item ${i}`).toMatchObject({
      outcome: 'matched',
      product: 'centos-stream',
      cycle: { name: cycle },
    });
  }
  expect(check.data.results[0]?.support?.find((p) => p.phase === 'standard')?.until).toBe(
    '2024-05-31',
  );
  expect(check.data.results[6]?.related).toContainEqual(
    expect.objectContaining({
      relation: 'installed_on',
      product: 'centos-stream',
      cycle: expect.objectContaining({ name: '8' }),
    }),
  );
  expect(check.data.results[7]?.related).toContainEqual(
    expect.objectContaining({
      relation: 'installed_on',
      product: 'centos-stream',
      cycle: expect.objectContaining({ name: '8' }),
    }),
  );
  expect(check.data.results[8]?.related).toContainEqual(
    expect.objectContaining({
      relation: 'packaged_by',
      product: 'centos-stream',
      cycle: expect.objectContaining({ name: '8' }),
    }),
  );
  expect(check.data.notice).toBeUndefined();
  expect(check.text).toContain('`centos-stream`');
  expect(check.text).toContain('installed_on: `centos-stream`');
  expect(check.text).toContain('packaged_by: `centos-stream`');

  for (const product of [
    'centos8-stream',
    'CentOS 8 (Stream)',
    'centos-stream9',
    'CentOS 8 Stream.',
    'CentOS 9 Stream.',
    '(CentOS 8 Stream)',
    '"CentOS 8 Stream"',
  ]) {
    const get = await callTool(getProductTool, { product, include_ended: true });
    expect(get.data.product?.name, product).toBe('centos-stream');
    expect(get.text, product).toContain('centos-stream');
    const list = await callTool(listExpiringTool, { products: [product] });
    expect(list.data.scope?.[0]?.products, product).toEqual(['centos-stream']);
    expect(list.text, product).toContain('centos-stream');
  }
});

it.each([
  ['Galaxy S23 Ultra', 'Android 14 (UP1A.231005.007.S918BXXU3CXD3)', 'android', '14'],
  ['Galaxy S24 Ultra', 'Android 15 (AP3A.240905.015.A2.S928BXXU4BYC1)', 'android', '15'],
  ['Galaxy S23 Ultra', 'Android 14; Build/UP1A.231005.007.S918BXXU3CXD3', 'android', '14'],
  ['Galaxy S23 Ultra', 'Android 14 Build/UP1A.231005.007.S918BXXU3CXD3', 'android', '14'],
  ['Surface Pro 9', 'Windows 11 Pro 23H2 64-bit', 'windows', '11-23h2-w'],
  ['Surface Pro 9', 'Windows 11 Pro 23H2 32-bit', 'windows', '11-23h2-w'],
  ['Surface Pro 9', 'Windows 11 Pro 23H2 64 bit', 'windows', '11-23h2-w'],
  ['Surface Pro 9', 'Windows 11 Pro 23H2 (KB5034765, KB5034467)', 'windows', '11-23h2-w'],
  ['Surface Pro 9', 'Windows 11 Pro 23H2 (KB5034765; KB5034467)', 'windows', '11-23h2-w'],
  ['Surface Pro 9', 'Windows 11 Pro 23H2 (x64, KB5034765)', 'windows', '11-23h2-w'],
  ['Surface Pro 9', 'Windows 11 Pro 23H2 (64-bit, KB5034765)', 'windows', '11-23h2-w'],
  ['Raspberry Pi 4', 'Debian 12 64-bit', 'debian', '12'],
  ['Galaxy S21', 'Android 13 (G991BXXU7EWCA)', 'android', '13'],
  ['Galaxy S21', 'Android 13 (G991BXXU7EWCA, One UI 5.1)', 'android', '13'],
  ['Galaxy S23', 'Android 14 (S918BXXS6CXH7)', 'android', '14'],
  ['Galaxy A54', 'Android 14 (A546BXXU9CXJ1)', 'android', '14'],
  ['Pixel 8', 'Android 14; Build/UP1A.231005.007', 'android', '14'],
  ['Pixel 8', 'Android 14 Build/UP1A.231005.007', 'android', '14'],
  ['Pixel 8', 'Android 14 (Build/UP1A.231005.007)', 'android', '14'],
  ['Pixel 8', 'Android 14; Build/TP1A.220624.014', 'android', '14'],
  ['Pixel 8', 'Android 14; Build/N2G48H', 'android', '14'],
  ['iPhone 15', 'iOS 17.5.1 arm64e', 'ios', '17'],
  ['iPhone 15', 'iOS 17.5.1 (21F90, arm64e)', 'ios', '17'],
  ['iPad Air 5', 'iPadOS 17.5.1 arm64e', 'ipados', '17'],
])(
  'confirms installed_on without unchecked notice for %s %s',
  async (product, version, os, cycle) => {
    const { data, text } = await callTool(checkVersionsTool, {
      items: [{ product, version }, { product: `${product} ${version}` }],
    });
    for (const row of data.results) {
      expect(row.related).toContainEqual(
        expect.objectContaining({
          relation: 'installed_on',
          product: os,
          cycle: expect.objectContaining({ name: cycle }),
        }),
      );
    }
    expect(data.notice).toBeUndefined();
    expect(text).toContain(`installed_on: \`${os}\``);
    expect(text).not.toContain('not checked');
  },
);

it.each([
  ['Surface Pro 9', 'Windows 11 Pro 23H2 64-bit 24H2'],
  ['Surface Pro 9', 'Windows 11 Pro 23H2 64 bit 24H2'],
  ['Surface Pro 9', 'Windows 11 Pro 23H2 (KB5034765, 24H2)'],
  ['Surface Pro 9', 'Windows 11 Pro 23H2 (KB5034765, Office 2019)'],
  ['Surface Pro 9', 'Windows 11 Pro 23H2, KB5034765 now/24H2'],
  ['Galaxy S21', 'Android 13 (14)'],
  ['Galaxy S23 Ultra', 'Android 14 (UP1A.231005.007.S918BXXU3CXD3) now 15'],
  ['Galaxy S21', 'Android 13 (G991BXXU7EWCA) now 14'],
  ['Galaxy S21', 'Android 13 (G991BXXU7EWCA, 14)'],
  ['Galaxy S21', 'Android 13 (G991BXXU7EWCA) (14)'],
  ['Pixel 8', 'Android 14; Build/UP1A.231005.007 now 15'],
  ['Pixel 8', 'Android 14 Build/UP1A.231005.007 now 15'],
  ['Pixel 8', 'Android 14; API 34 now/15'],
  ['Pixel 8', 'Android 14; API 34 Android/15'],
  ['iPhone 12', 'iOS 14; Safari 14 now/17'],
  ['iPhone 15', 'iOS 16 / 17'],
  ['iPhone 15', 'iOS 17.5.1 arm64e now 18'],
])(
  'withholds installed_on for conflicting or parenthesized-product OS text %s %s',
  async (product, version) => {
    for (const result of deviceInputForms(product, version)) {
      expect(result.host).toBeUndefined();
    }
    const { data, text } = await callTool(checkVersionsTool, {
      items: [{ product, version }, { product: `${product} ${version}` }],
    });
    for (const row of data.results) {
      expect(row.related?.some((r) => r.relation === 'installed_on')).not.toBe(true);
    }
    expect(data.notice).toBeDefined();
    expect(text).not.toContain('installed_on:');
    expect(text).toContain('not checked');
  },
);
