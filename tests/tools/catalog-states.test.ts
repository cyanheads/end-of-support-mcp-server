/**
 * @fileoverview What every tool answers while no catalog has loaded, after a refresh has failed, and as
 * the day changes under a copy that stays the same.
 * @module tests/tools/catalog-states.test
 */

import type { AnyToolDefinition } from '@cyanheads/mcp-ts-core';
import { JsonRpcErrorCode } from '@cyanheads/mcp-ts-core/errors';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { checkVersionsTool } from '@/mcp-server/tools/definitions/check-versions.tool.js';
import { getProductTool } from '@/mcp-server/tools/definitions/get-product.tool.js';
import { listExpiringTool } from '@/mcp-server/tools/definitions/list-expiring.tool.js';
import { listReferenceTool } from '@/mcp-server/tools/definitions/list-reference.tool.js';
import { searchProductsTool } from '@/mcp-server/tools/definitions/search-products.tool.js';
import { initPolicyService } from '@/services/snapshot/policy-service.js';
import { initSnapshotService, type SnapshotService } from '@/services/snapshot/snapshot-service.js';
import { catalogBody, NOW } from '../helpers/catalog.js';
import { ARCHIVE_URL, policyArchive } from '../helpers/policy-archive.js';
import {
  advance,
  answer,
  refused,
  settle,
  silent,
  upstream,
} from '../helpers/scripted-upstream.js';
import { callTool, failTool } from '../helpers/tool-calls.js';

const DAY = 24 * 60 * 60 * 1000;

/** One call of each tool that reads the catalog. */
const CATALOG_CALLS: readonly (readonly [string, AnyToolDefinition, Record<string, unknown>])[] = [
  ['lifecycle_check_versions', checkVersionsTool, { items: ['nodejs 20'] }],
  ['lifecycle_get_product', getProductTool, { product: 'nodejs' }],
  ['lifecycle_search_products', searchProductsTool, { text: 'nodejs' }],
  ['lifecycle_list_expiring', listExpiringTool, { products: ['nodejs'] }],
  ...['categories', 'tags', 'identifiers', 'coverage'].map(
    (topic) => [`lifecycle_list_reference ${topic}`, listReferenceTool, { topic }] as const,
  ),
];

let service: SnapshotService | undefined;

/** The products named, as a whole catalog. */
function catalogOf(...names: string[]) {
  const result = catalogBody().result.filter(({ name }) => names.includes(name));
  return { ...catalogBody(), result, total: result.length };
}

async function start(policyFor?: string) {
  const policies = initPolicyService();
  if (policyFor) {
    upstream.route({ match: ARCHIVE_URL, respond: await policyArchive([policyFor]) });
    await policies.refresh();
  }
  service = initSnapshotService({ now: () => new Date() });
  service.start();
  await settle();
}

beforeEach(() => {
  vi.useFakeTimers({ now: new Date(NOW), toFake: ['setTimeout', 'clearTimeout', 'Date'] });
  upstream.install();
});

afterEach(async () => {
  await service?.stop();
  upstream.restore();
  upstream.reset();
  vi.useRealTimers();
});

/** The entries of topic `data` by name. */
async function readDataTopic() {
  const { data, text } = await callTool(listReferenceTool, { topic: 'data' });
  const entries = new Map(data.entries.map((entry) => [entry.name, entry]));
  return { data, text, textOf: (name: string) => entries.get(name)?.description, entries };
}

describe('without a catalog', () => {
  beforeEach(async () => {
    answer(refused);
    await start();
  });

  it.each(CATALOG_CALLS)('%s says to retry and where to look', async (_, definition, input) => {
    const recovery =
      'Retry the same call in about 30 seconds. Call lifecycle_list_reference with topic data to see the load state.';
    const failure = await failTool(definition, input);
    expect(failure).toMatchObject({
      code: JsonRpcErrorCode.ServiceUnavailable,
      data: { reason: 'snapshot_unavailable', retryable: true, recovery: { hint: recovery } },
    });
    expect(failure.text).toContain(recovery);
  });

  it.each(['status', 'matching', 'find_version', 'product_notes'] as const)(
    'topic %s is answered all the same',
    async (topic) => {
      const { data, text } = await callTool(listReferenceTool, { topic });
      expect(data.entries.length).toBeGreaterThan(5);
      expect(data).toMatchObject({ checked_on: '2026-12-22', data_generated_at: null });
      expect(text).toContain('**Catalog built:** not loaded');
    },
  );

  it('topic data has the failure, and the license all the same', async () => {
    const { data, entries, textOf } = await readDataTopic();
    expect(entries.get('catalog')).toMatchObject({ description: 'not loaded', count: 0 });
    expect(textOf('built')).toBe('not loaded');
    expect(textOf('last checked against the source')).toBe('never');
    expect(textOf('last failure')).toMatch(/^2026-12-22T12:00:00\.000Z: \S/);
    expect(textOf('license')).toContain('Copyright 2020 endoflife.date contributors');
    expect(data.data_generated_at).toBeNull();
    // Nothing is stale, since there is nothing.
    expect(data).not.toHaveProperty('notice');
  });
});

describe('while the first load runs', () => {
  beforeEach(async () => {
    answer(silent);
    await start();
  });

  it('topic data says so without waiting for it', async () => {
    const { textOf } = await readDataTopic();
    expect(textOf('catalog')).toBe('not loaded, load in progress');
    expect(textOf('last failure')).toBe('none');
  });

  it('a caller can stop waiting', async () => {
    const caller = new AbortController();
    const call = failTool(checkVersionsTool, { items: ['nodejs'] }, { signal: caller.signal });
    await settle();
    caller.abort();
    expect(await call).toMatchObject({ code: JsonRpcErrorCode.RequestCancelled });
  });
});

describe('with a copy that could not be refreshed', () => {
  const STALE =
    'The catalog could not be refreshed since 2026-12-22T12:00:00.000Z. Dates are from the copy built 2026-12-22T00:08:37+00:00.';

  beforeEach(async () => {
    answer(Response.json(catalogOf('nodejs', 'discourse', 'postgresql', 'debian')), refused);
    await start();
    await advance(DAY);
    expect(upstream.calls).toHaveLength(2);
  });

  it.each([
    ...CATALOG_CALLS,
    ...['status', 'data'].map(
      (topic) => [`lifecycle_list_reference ${topic}`, listReferenceTool, { topic }] as const,
    ),
  ])('%s answers from it and says how old it is', async (_, definition, input) => {
    const { data, text } = await callTool(definition, input);
    expect(data).toMatchObject({
      checked_on: '2026-12-23',
      data_generated_at: '2026-12-22T00:08:37+00:00',
    });
    const { notice = '' } = data as { notice?: string };
    expect(notice.split('\n').at(-1)).toBe(STALE);
    expect(text).toContain('> The catalog could not be refreshed since');
  });

  it('has that beside the other notices', async () => {
    const { data } = await callTool(getProductTool, { product: 'nodejs 99' });
    expect(data.notice?.split('\n')).toEqual([
      '"99" was not used to pick a cycle. Check it with lifecycle_check_versions.',
      '18 ended cycles are not shown. Set include_ended to true to include them.',
      'Policy text has not loaded yet. Repeat the call shortly, or see product_url for the page.',
      STALE,
    ]);
  });

  it('topic data has the copy and the failure', async () => {
    const { entries, textOf } = await readDataTopic();
    expect(entries.get('catalog')).toMatchObject({ description: 'loaded', count: 4 });
    expect(textOf('last checked against the source')).toBe('2026-12-22T12:00:00.000Z');
    expect(textOf('last failure')).toMatch(/^2026-12-23T12:00:00\.000Z: \S/);
  });

  it('computes statuses for the new day', async () => {
    // Its last supported day was the 22nd.
    const { data } = await callTool(checkVersionsTool, { items: ['discourse 2026.10'] });
    expect(data.results[0]).toMatchObject({ status: 'ended', standard_support: 'ended' });
    const { data: expiring } = await callTool(listExpiringTool, {});
    expect(expiring.window).toEqual({ from: '2026-12-23', to: '2027-03-23' });
    expect(expiring.events.map(({ date }) => date)).not.toContain('2026-12-22');
  });
});

describe('with a catalog of its own', () => {
  it('reports only omissions in the copy being served, through revalidation and recovery', async () => {
    const body = catalogBody();
    const result = body.result.map((product) =>
      product.name === 'python' ? { ...product, label: null } : product,
    );
    answer(
      Response.json({ ...body, result }, { headers: { etag: '"partial"' } }),
      new Response(null, { status: 304 }),
      refused,
      Response.json(body),
    );
    await start('python');
    const warning =
      'Partial catalog. Skipped python. See lifecycle_list_reference with topic data for details.';
    for (const [, definition, input] of CATALOG_CALLS) {
      const { data, text } = await callTool(definition, input);
      expect(data).toMatchObject({ notice: expect.stringContaining(warning) });
      expect(text).toContain('Partial catalog. Skipped python.');
    }
    const missing = await callTool(getProductTool, { product: 'python' });
    expect(missing.data).toMatchObject({ outcome: 'product_not_found', notice: warning });
    expect(missing.data.guidance).toBeTruthy();
    await advance(DAY);
    expect((await readDataTopic()).data.notice).toBe(warning);
    await advance(DAY);
    const stale = await callTool(listReferenceTool, { topic: 'status' });
    expect(stale.data.notice?.split('\n')).toEqual([
      warning,
      expect.stringContaining('could not be refreshed'),
    ]);
    expect(stale.text).toContain('Partial catalog. Skipped python.');
    await advance(60_000);
    expect((await readDataTopic()).data.notice).toBeUndefined();
    const restored = await callTool(getProductTool, { product: 'python', include_ended: true });
    expect(restored.data.outcome).toBe('found');
    expect(restored.data.notice).toBeUndefined();
  });

  it('topic data names the products that were skipped', async () => {
    const body = catalogOf(
      ...catalogBody()
        .result.slice(0, 40)
        .map(({ name }) => name),
    );
    const [first, ...others] = body.result;
    answer(
      Response.json({
        ...body,
        result: [{ ...first, label: null }, ...others.slice(0, -1), { ...others.at(-1), name: '' }],
      }),
    );
    await start();
    const { data, entries } = await readDataTopic();
    expect(entries.get('catalog')?.count).toBe(38);
    expect(entries.get('skipped products')).toMatchObject({
      count: 2,
      description: expect.stringContaining(`${first?.name}: `),
    });
    expect(data.notice).toContain('Skipped adonisjs, #39.');
  });

  it('topic coverage stops calling a product absent once it is there', async () => {
    const body = catalogOf('nodejs', 'debian');
    const [added] = catalogOf('postgresql').result;
    const dsm = { ...added, name: 'synology-dsm', label: 'Synology DSM', aliases: [] };
    const absent = async () => {
      const { data } = await callTool(listReferenceTool, { topic: 'coverage' });
      return data.entries.map(({ name }) => name).filter((name) => name.startsWith('not tracked'));
    };

    answer(Response.json(body));
    await start();
    expect(await absent()).toContain('not tracked: Synology DSM');
    await service?.stop();

    answer(Response.json({ ...body, result: [...body.result, dsm], total: 3 }));
    await start();
    const left = await absent();
    expect(left).not.toContain('not tracked: Synology DSM');
    expect(left).toContain('not tracked: Huawei phones');
  });

  it('a list longer than the cap goes on in the next page', async () => {
    const [template] = catalogOf('postgresql').result;
    const [release] = template?.releases ?? [];
    if (!template || !release) throw new Error('The fixture has no PostgreSQL.');
    const releases = Array.from({ length: 510 }, (_, i) => ({ ...release, name: `r${i}` }));
    const products = Array.from({ length: 510 }, (_, i) => ({
      ...template,
      name: `product-${String(i).padStart(3, '0')}`,
      releases: i === 0 ? releases : [release],
    }));
    answer(Response.json({ ...catalogBody(), result: products, total: 510 }));
    await start('product-000');

    const notice = (limit: number) =>
      `limit ${limit} is above the most this tool returns in one call, so 500 was used. Continue with next_offset.`;
    const cycles = { product: 'product-000', include_ended: true };
    const { data: first } = await callTool(getProductTool, { ...cycles, limit: 510 });
    expect(first).toMatchObject({ total: 510, next_offset: 500, notice: notice(510) });
    expect(first.cycles).toHaveLength(500);
    const { data: rest } = await callTool(getProductTool, { ...cycles, limit: 500, offset: 500 });
    expect(rest.cycles?.map(({ name }) => name)).toEqual(
      releases.slice(500).map(({ name }) => name),
    );
    expect(rest).not.toHaveProperty('next_offset');

    const { data: page } = await callTool(searchProductsTool, { limit: 501 });
    expect(page).toMatchObject({ total: 510, next_offset: 500, notice: notice(501) });
    expect(page.products.at(-1)?.name).toBe('product-499');
    const { data: last } = await callTool(searchProductsTool, { limit: 500, offset: 500 });
    expect(last.products.map(({ name }) => name)).toEqual(
      products.slice(500).map(({ name }) => name),
    );
  });
});
