/**
 * @fileoverview Package resolutions, notices and exclusions on the tool surfaces.
 * @module tests/tools/dependency-inputs.tool.test
 */

import { afterAll, beforeAll, expect, it } from 'vitest';
import { checkVersionsTool } from '@/mcp-server/tools/definitions/check-versions.tool.js';
import { getProductTool } from '@/mcp-server/tools/definitions/get-product.tool.js';
import { listExpiringTool } from '@/mcp-server/tools/definitions/list-expiring.tool.js';
import type { SnapshotService } from '@/services/snapshot/snapshot-service.js';
import { loadSnapshotService } from '../helpers/loaded-service.js';
import { callTool } from '../helpers/tool-calls.js';

let service: SnapshotService;

beforeAll(async () => {
  service = await loadSnapshotService();
});
afterAll(() => service.stop());

it('distinguishes a requested Yarn descriptor from a resolved locator', async () => {
  const { data, text } = await callTool(checkVersionsTool, {
    items: [
      { product: 'react', version: 'react@npm:^17.0.0' },
      { product: 'react', version: 'react@npm:17.0.2' },
    ],
  });
  expect(data.results).toMatchObject([
    { outcome: 'version_needed' },
    { outcome: 'matched', cycle: { name: '17' } },
  ]);
  expect(text).toContain('### 0. version_needed');
  expect(text).toContain('### 1. matched');
});

it.each([
  ['vue', '"vue@npm:^2.7.14":\n  version: 2.7.16\n  resolution: "vue@npm:2.7.16"', '2.7'],
  ['react', 'react@^17.0.0:\n  version "17.0.2"', '17'],
  ['django', 'Resolved 6 packages in 6ms\ndjango v4.2.7\n└── sqlparse v0.6.1', '4.2'],
  ['react', '$ npm ls react\nshop@1.0.0 /srv/shop\n└── react@17.0.2', '17'],
])('checks %s from %j without leftover metadata', async (product, version, name) => {
  const { data, text } = await callTool(checkVersionsTool, { items: [{ product, version }] });
  expect(data.results[0]).toMatchObject({
    outcome: 'matched',
    cycle: { name },
    input: { product, version },
  });
  expect(text).toContain(`**Cycle:** \`${name}\``);
  expect(data.notice).toBeUndefined();
  expect(text).not.toContain('not checked');
});

it('reports an unrelated entry after a lock without losing a resolved patch', async () => {
  const version = 'react@^17.0.0:\n  version "17.0.2"\n  Redis 7.2';
  const { data, text } = await callTool(checkVersionsTool, {
    items: [{ product: 'react', version }],
  });
  expect(data.results[0]).toMatchObject({ outcome: 'matched', behind_latest: 'no' });
  expect(data.notice).toContain('Redis 7.2');
  expect(text).toContain('not checked');
});

it('keeps a prefixed empty npm tree open', async () => {
  const version = '$ npm ls react\nreact@17.0.2 /srv/shop\n(empty)';
  const { data, text } = await callTool(checkVersionsTool, {
    items: [{ product: 'react', version }],
  });
  expect(data.results[0]).toMatchObject({ outcome: 'version_needed' });
  expect(text).toContain('### 0. version_needed');
  expect(data.notice).toBeUndefined();
});

it('keeps a single allowed cycle distinct from an installed patch', async () => {
  const { data, text } = await callTool(checkVersionsTool, {
    items: [{ product: 'python', version: 'python3>=3.8,<3.9' }],
  });
  expect(data.results[0]).toMatchObject({
    outcome: 'matched',
    cycle: { name: '3.8' },
    behind_latest: 'unknown',
  });
  expect(text).toContain('**Behind latest:** unknown');
});

it('keeps the original sign and excludes the wildcard cycle', async () => {
  const version = 'python≠3.8.*,>=3.7,<3.11';
  const { data, text } = await callTool(checkVersionsTool, {
    items: [{ product: 'python', version }],
  });
  expect(data.results[0]).toMatchObject({
    outcome: 'ambiguous_cycle',
    input: { version },
    candidates: [{ name: '3.10' }, { name: '3.9' }, { name: '3.7' }],
  });
  expect(text).toContain(version);
  expect(text).toContain('### 0. ambiguous_cycle');
});

it('keeps inventory after pins and marker conditions', async () => {
  const { data } = await callTool(checkVersionsTool, {
    items: [
      { product: 'django', version: 'Django==3.2.25\nDjango==4.2.7' },
      {
        product: 'python',
        version: 'python_version >= "3.8" and sys_platform == "win32" and Django>=4.2',
      },
      {
        product: 'python',
        version: 'python_version >= "3.8" and sys_platform == "win32", Redis 7',
      },
    ],
  });
  expect(data.notice).toContain('Django==4.2.7');
  expect(data.notice).toContain('Django>=4.2');
  expect(data.notice).toContain('Redis 7');
});

it('keeps the entire dependency range and reports only the foreign dependency', async () => {
  const product = 'python3 (>= 3.8), python3 (<< 3.11), libc6 (>= 2.34)';
  const { data, text } = await callTool(checkVersionsTool, {
    items: [{ product }, { product: 'python', version: product }],
  });
  for (const result of data.results)
    expect(result.candidates?.map((c) => c.name)).toEqual(['3.10', '3.9', '3.8']);
  expect(data.notice).toContain('libc6');
  expect(data.notice).not.toContain('python3');
  expect(text).toContain('### 1. ambiguous_cycle');
  const history = await callTool(getProductTool, { product, include_ended: true });
  expect(history.data.cycles?.map((c) => c.name)).toEqual(['3.10', '3.9', '3.8']);
  expect(history.text).toContain('libc6');
  const events = await callTool(listExpiringTool, {
    products: [product],
    from: '2024-01-01',
    to: '2028-12-31',
  });
  expect(events.data.events.map((e) => e.cycle)).toEqual(['3.8', '3.9', '3.10']);
  expect(events.text).toContain('libc6');
});

it('filters cycles and expirations by the same exclusion', async () => {
  const product = 'python ≠3.8.*';
  const list = await callTool(listExpiringTool, {
    products: [product],
    from: '2024-01-01',
    to: '2025-12-31',
  });
  expect(list.data.events.map((e) => e.cycle)).toEqual(['3.9']);
  expect(list.text).toContain('3.9');
  const result = await callTool(getProductTool, { product, include_ended: true, limit: 500 });
  expect(result.data.cycles).toBeDefined();
  const names = result.data.cycles?.map((c) => c.name);
  expect(names).not.toContain('3.8');
  expect(names).toContain('3.9');
  expect(result.text).toContain('3.9');
});

it('matches spaced Unicode comparison signs across check, get_product, and list_expiring', async () => {
  const product = 'Python ≥ 3.8';
  const ascii = 'Python >= 3.8';
  const checkU = await callTool(checkVersionsTool, { items: [{ product }] });
  const checkA = await callTool(checkVersionsTool, { items: [{ product: ascii }] });
  expect(checkU.data.results[0]?.outcome).toBe('ambiguous_cycle');
  expect(checkU.data.results[0]?.candidates).toEqual(checkA.data.results[0]?.candidates);
  expect(checkU.text).toContain('### 0. ambiguous_cycle');

  const getU = await callTool(getProductTool, { product, include_ended: true, limit: 500 });
  const getA = await callTool(getProductTool, { product: ascii, include_ended: true, limit: 500 });
  expect(getU.data.cycles?.map((c) => c.name)).toEqual(getA.data.cycles?.map((c) => c.name));

  const listU = await callTool(listExpiringTool, {
    products: [product],
    from: '2024-01-01',
    to: '2028-12-31',
  });
  const listA = await callTool(listExpiringTool, {
    products: [ascii],
    from: '2024-01-01',
    to: '2028-12-31',
  });
  expect(listU.data.events.map((e) => e.cycle)).toEqual(listA.data.events.map((e) => e.cycle));
});

it('resolves pnpm-lock.yaml entries with no metadata notice on both surfaces', async () => {
  const { data, text } = await callTool(checkVersionsTool, {
    items: [
      { product: 'vue', version: 'vue@2.7.16:\n    resolution: {integrity: sha512-xx}' },
      {
        product: 'nextjs',
        version:
          "next@12.3.4:\n    resolution: {integrity: sha512-xx}\n    engines: {node: '>=12.22.0'}",
      },
    ],
  });
  expect(data.results).toMatchObject([
    { outcome: 'matched', product: 'vue', cycle: { name: '2.7' }, status: 'extended_only' },
    { outcome: 'matched', product: 'nextjs', cycle: { name: '12' }, status: 'ended' },
  ]);
  expect(data.notice).toBeUndefined();
  expect(text).toContain('`2.7`');
  expect(text).toContain('`12`');
  expect(text).not.toContain('not checked');
});

it('reports the unchecked alternative in a pipe-separated Debian dependency', async () => {
  const { data, text } = await callTool(checkVersionsTool, {
    items: [{ product: 'postgresql', version: 'postgresql (>= 13) | mysql-server (>= 8)' }],
  });
  expect(data.results[0]).toMatchObject({ outcome: 'version_needed', product: 'postgresql' });
  expect(data.notice).toContain('mysql-server (>= 8)');
  expect(text).toContain('mysql-server');
});

it.each([
  ['mariadb', 'mariadb-server (>= 1:10.11~)', 'default-mysql-server (>= 1.0)'],
  ['go', 'golang-go (>= 2:1.17~)', 'gccgo-go'],
])('keeps %s open and names every alternative', async (product, first, alternative) => {
  const version = `${first} | ${alternative} | postgresql (>= 13)`;
  const { data, text } = await callTool(checkVersionsTool, { items: [{ product, version }] });
  expect(data.results[0]?.outcome).toBe('version_needed');
  expect(text).toContain('### 0. version_needed');
  expect(data.notice).toContain(alternative);
  expect(data.notice).toContain('postgresql (>= 13)');
  expect(text).toContain('not checked');
});

it('keeps Java requirements scoped to the selected distribution', async () => {
  const { data, text } = await callTool(checkVersionsTool, {
    items: [
      { product: 'eclipse-temurin', version: 'javaVersion: ">=17"' },
      { product: 'eclipse-temurin', version: 'javaVersion: ">=17 <18"' },
      { product: 'Java', version: 'javaVersion: ">=17"' },
      { product: 'eclipse-temurin', version: '>=17' },
    ],
  });
  expect(data.results[0]?.candidates).toEqual(data.results[3]?.candidates);
  expect(data.results[1]).toMatchObject({
    outcome: 'matched',
    cycle: { name: '17' },
    behind_latest: 'unknown',
  });
  expect(data.results[2]?.outcome).toBe('ambiguous_product');
  expect(text).toContain('### 0. ambiguous_cycle');
  expect(text).toContain('### 2. ambiguous_product');
});

it('reads locked importer versions independently of specifiers and ignores foreign rows', async () => {
  const version = 'vue:\n  specifier: ^2.6.0\n  version: 2.7.16';
  const { data, text } = await callTool(checkVersionsTool, {
    items: [
      { product: 'vue', version },
      { product: 'react', version },
      { product: 'vue', version: 'vue:\n  specifier: ^2.6.0' },
    ],
  });
  expect(data.results).toMatchObject([
    { outcome: 'matched', cycle: { name: '2.7' }, behind_latest: 'no' },
    { outcome: 'version_needed' },
    { outcome: 'version_needed' },
  ]);
  expect(data.notice).toBeUndefined();
  expect(text).toContain('**Cycle:** `2.7`');
});

it.each(['Python >= 3.8 required', 'Python ≥ 3.8 required'])(
  'retains the whole bound of %s across tools',
  async (product) => {
    const check = await callTool(checkVersionsTool, { items: [{ product }] });
    expect(check.data.results[0]?.outcome).toBe('ambiguous_cycle');
    expect(check.text).toContain('### 0. ambiguous_cycle');
    const history = await callTool(getProductTool, { product, include_ended: true });
    expect(history.data.cycles?.map((c) => c.name)).toContain('3.9');
    expect(history.text).toContain('3.9');
    const list = await callTool(listExpiringTool, {
      products: [product],
      from: '2024-01-01',
      to: '2025-12-31',
    });
    expect(list.data.events.map((e) => e.cycle)).toEqual(['3.8', '3.9']);
    expect(list.text).toContain('3.9');
  },
);

it('explains unreadable requirements on every surface', async () => {
  const product = 'Python >= 3.8, < bogus';
  const check = await callTool(checkVersionsTool, {
    items: [
      { product },
      { product: 'python', version: '>= 3.8, < bogus' },
      { product: 'redis', version: '"ioredis": "^5.0.0"' },
    ],
  });
  for (const result of check.data.results) {
    expect(result.outcome).toBe('cycle_not_found');
    expect(result.guidance).toContain('installed version');
  }
  expect(check.text).toContain('installed version');
  const history = await callTool(getProductTool, { product });
  expect(history.data.notice).toContain('installed version');
  expect(history.text).toContain('installed version');
  const list = await callTool(listExpiringTool, { products: [product] });
  expect(list.data.unresolved_products?.[0]?.guidance).toContain('installed version');
  expect(list.text).toContain('installed version');
});

it.each(['Version: 4.2.10\nRequires-Python: >=3.8', 'Requires-Python: >=3.8\nVersion: 4.2.10'])(
  'separates %j from later inventory',
  async (fields) => {
    const version = `${fields}\nRedis 7`;
    const { data, text } = await callTool(checkVersionsTool, {
      items: [
        { product: 'django', version },
        { product: 'python', version },
      ],
    });
    expect(data.results[0]).toMatchObject({ outcome: 'matched', cycle: { name: '4.2' } });
    expect(data.results[1]?.candidates?.at(-1)?.name).toBe('3.8');
    expect(data.notice).toContain('Redis 7');
    expect(data.notice).not.toContain('Requires-Python');
    expect(text).toContain('### 0. matched');
    expect(text).toContain('### 1. ambiguous_cycle');
  },
);

it.each([
  ['  version: 3.4.21\n  version: 2.7.16', 'version_needed'],
  ['  version: 3.4.21 # installed', 'matched'],
  ['  version: "3.4.21" # installed', 'matched'],
])('distinguishes importer duplicates from inline comments in %j', async (line, outcome) => {
  const version = `vue:\n  specifier: ^3.0.0\n${line}`;
  const { data, text } = await callTool(checkVersionsTool, {
    items: [{ product: 'vue', version }],
  });
  expect(data.results[0]?.outcome).toBe(outcome);
  if (outcome === 'matched') expect(data.results[0]?.cycle?.name).toBe('3.4');
  expect(text).toContain(`### 0. ${outcome}`);
});

it('reports the unchecked Debian branch on all product surfaces', async () => {
  const product = 'Depends: redis-server (>= 5:7.0~) | other';
  const check = await callTool(checkVersionsTool, { items: [{ product }] });
  const history = await callTool(getProductTool, { product });
  const list = await callTool(listExpiringTool, { products: [product] });
  expect(check.data.results[0]?.outcome).toBe('version_needed');
  for (const response of [check, history, list]) {
    expect(response.data.notice).toContain('other');
    expect(response.text).toContain('other');
  }
});
