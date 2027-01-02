/**
 * @fileoverview Policy text through the archive, refresh lifecycle and both tool outputs.
 * @module tests/services/snapshot/policy-service.test
 */

import { gunzipSync, gzipSync } from 'node:zlib';
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { getProductTool } from '@/mcp-server/tools/definitions/get-product.tool.js';
import { readPolicyArchive } from '@/services/snapshot/policy-archive.js';
import { getPolicyService, initPolicyService } from '@/services/snapshot/policy-service.js';
import type { SnapshotService } from '@/services/snapshot/snapshot-service.js';
import { readMarkdown } from '../../helpers/commonmark.js';
import { loadSnapshotService } from '../../helpers/loaded-service.js';
import { ARCHIVE_URL, policyArchive } from '../../helpers/policy-archive.js';
import { advance, settle, silent, upstream } from '../../helpers/scripted-upstream.js';
import { callTool } from '../../helpers/tool-calls.js';

const MINUTE_MS = 60 * 1000;
const DAY_MS = 24 * 60 * MINUTE_MS;

const UNLOADED_NOTICE =
  'Policy text has not loaded yet. Repeat the call shortly, or see product_url for the page.';
const UNAVAILABLE_NOTICE =
  'Policy text is unavailable for this product. See product_url for the page.';
const STALE_NOTICE =
  'Policy text could not be refreshed. Check product_url for the current policy.';
const STALE_ABSENT_NOTICE =
  'Policy text could not be refreshed and none is held for this product. Check product_url for the current policy.';

let catalog: SnapshotService;
beforeAll(async () => {
  catalog = await loadSnapshotService();
});
afterAll(() => catalog.stop());

beforeEach(() => {
  vi.useFakeTimers({
    toFake: ['Date', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'],
  });
  upstream.install();
  initPolicyService();
});

afterEach(async () => {
  await getPolicyService().stop();
  upstream.restore();
  upstream.reset();
  vi.useRealTimers();
});

function answer(...responses: Response[]) {
  upstream.route(...responses.map((respond) => ({ match: ARCHIVE_URL, once: true, respond })));
}

it('keeps literal policy text across empty pages and takes no instructions from it', async () => {
  const source =
    '> {: .warning }\n> Warning\n{: .note }\n[Read](/ubuntu)\n{% include table.html\nrows=cycles %}\n---\n[^1]: **still here**\n```\n# Policy\n```';
  const expected =
    '> Warning\n[Read](https://endoflife.date/ubuntu)\n\n---\n[^1]: **still here**\n```\n# Policy\n```';
  answer(await policyArchive(['claude'], source));
  await getPolicyService().refresh();
  for (const offset of [0, 500]) {
    const { data, text } = await callTool(getProductTool, {
      product: 'claude',
      offset,
      limit: 501,
    });
    expect(data.product?.policy_text).toBe(expected);
    expect(readMarkdown([text])[0]).toContain(expected);
    expect(data.notice).toContain('501');
    if (offset) expect(data.cycles).toEqual([]);
  }
  const missing = await callTool(getProductTool, { product: 'ubuntu' });
  expect(missing.data.product?.policy_text).toBeNull();
  expect(missing.data.notice?.split('\n').at(-1)).toBe(UNAVAILABLE_NOTICE);
  expect(readMarkdown([missing.text])[0]).toContain(UNAVAILABLE_NOTICE);
  expect(upstream.calls).toHaveLength(1);
});

it('answers from the catalog during a stalled first load and aborts it at shutdown', async () => {
  upstream.route({ match: ARCHIVE_URL, respond: silent });
  const service = getPolicyService();
  service.start();
  const found = await callTool(getProductTool, { product: 'python', include_ended: true });
  expect(found.data.product?.policy_text).toBeNull();
  expect(found.data.total).toBe(23);
  expect(found.data.notice).toBe(UNLOADED_NOTICE);
  expect(readMarkdown([found.text])[0]).toContain(UNLOADED_NOTICE);
  for (const product of ['Zoom', 'Java 17']) {
    const miss = await callTool(getProductTool, { product });
    expect(miss.data.product).toBeUndefined();
    expect(miss.data.notice).toBeUndefined();
    expect(miss.text).not.toContain('Policy text');
  }
  expect(upstream.calls).toHaveLength(1);
  await service.stop();
  expect(upstream.calls[0]?.request.signal.aborted).toBe(true);
  expect(vi.getTimerCount()).toBe(0);
  await advance(DAY_MS);
  expect(upstream.calls).toHaveLength(1);
});

it('distinguishes unloaded (idle and failed initial) from loaded-absent in both outputs', async () => {
  const service = getPolicyService();
  const idle = await callTool(getProductTool, { product: 'nodejs', include_ended: true });
  expect(idle.data.product?.policy_text).toBeNull();
  expect(idle.data.notice).toBe(UNLOADED_NOTICE);
  expect(readMarkdown([idle.text])[0]).toContain(UNLOADED_NOTICE);
  expect(upstream.calls).toHaveLength(0);

  const idleMiss = await callTool(getProductTool, { product: 'Zoom' });
  expect(idleMiss.data.notice).toBeUndefined();
  expect(idleMiss.text).not.toContain('Policy text');

  answer(new Response('gone', { status: 404 }));
  service.start();
  await settle();
  expect(upstream.calls).toHaveLength(1);

  const afterFailure = await callTool(getProductTool, { product: 'nodejs', include_ended: true });
  expect(afterFailure.data.product?.policy_text).toBeNull();
  expect(afterFailure.data.notice).toBe(UNLOADED_NOTICE);
  expect(readMarkdown([afterFailure.text])[0]).toContain(UNLOADED_NOTICE);
  expect(upstream.calls).toHaveLength(1);

  const failureMiss = await callTool(getProductTool, { product: 'Zoom' });
  expect(failureMiss.data.notice).toBeUndefined();
  expect(failureMiss.text).not.toContain('Policy text');
});

it('retains and discloses the held copy through failed, malformed and incomplete refreshes', async () => {
  const names = ['ubuntu', 'nodejs', 'python'];
  answer(
    await policyArchive(names, 'First'),
    new Response('gone', { status: 404 }),
    new Response('malformed'),
    await policyArchive(['ubuntu'], 'Partial'),
    await policyArchive(names, 'New'),
  );
  const service = getPolicyService();
  service.start();
  await service.refresh();
  expect(service.lookup('ubuntu')).toEqual({ text: 'First' });
  expect(service.lookup('debian')).toEqual({ text: null, notice: UNAVAILABLE_NOTICE });

  const waits = [DAY_MS, 1 * MINUTE_MS, 2 * MINUTE_MS];
  for (const [index, waitMs] of waits.entries()) {
    await advance(waitMs);
    const held = await callTool(getProductTool, { product: 'ubuntu', include_ended: true });
    expect(held.data.product?.policy_text).toBe('First');
    expect(held.data.notice).toBe(STALE_NOTICE);
    expect(readMarkdown([held.text])[0]).toContain(STALE_NOTICE);

    const absent = await callTool(getProductTool, { product: 'debian', include_ended: true });
    expect(absent.data.product?.policy_text).toBeNull();
    expect(absent.data.notice).toBe(STALE_ABSENT_NOTICE);
    expect(readMarkdown([absent.text])[0]).toContain(STALE_ABSENT_NOTICE);
    expect(upstream.calls).toHaveLength(index + 2);
  }

  await advance(5 * MINUTE_MS);
  expect(service.lookup('ubuntu')).toEqual({ text: 'New' });
  expect(service.lookup('debian')).toEqual({ text: null, notice: UNAVAILABLE_NOTICE });
  expect(upstream.calls).toHaveLength(5);
});

it('retries failed initial loads on the backoff schedule, resets to 24h on recovery, and restarts daily failures at 1m', async () => {
  answer(
    new Response('gone', { status: 404 }),
    new Response('gone', { status: 404 }),
    new Response('gone', { status: 404 }),
    new Response('gone', { status: 404 }),
    new Response('gone', { status: 404 }),
    new Response('gone', { status: 404 }),
    new Response('gone', { status: 404 }),
    new Response('gone', { status: 404 }),
    await policyArchive(['nodejs'], 'Recovered'),
    new Response('gone', { status: 404 }),
    new Response('gone', { status: 404 }),
    await policyArchive(['nodejs'], 'Refreshed'),
  );
  const service = getPolicyService();
  service.start();
  await settle();
  let requests = 1;
  expect(upstream.calls).toHaveLength(requests);
  expect(service.lookup('nodejs')).toEqual({ text: null, notice: UNLOADED_NOTICE });

  for (const minutes of [1, 2, 5, 10, 30, 30, 30]) {
    await advance(minutes * MINUTE_MS - 1);
    expect(upstream.calls, `just before ${minutes}m`).toHaveLength(requests);
    await advance(1);
    requests++;
    expect(upstream.calls, `after ${minutes}m`).toHaveLength(requests);
    expect(service.lookup('nodejs')).toEqual({ text: null, notice: UNLOADED_NOTICE });
  }

  await advance(30 * MINUTE_MS - 1);
  expect(upstream.calls).toHaveLength(requests);
  await advance(1);
  requests++;
  expect(upstream.calls).toHaveLength(requests);
  expect(service.lookup('nodejs')).toEqual({ text: 'Recovered' });

  const recovered = await callTool(getProductTool, { product: 'nodejs', include_ended: true });
  expect(recovered.data.product?.policy_text).toBe('Recovered');
  expect(recovered.data.notice).toBeUndefined();
  expect(upstream.calls).toHaveLength(requests);

  await advance(DAY_MS - 1);
  expect(upstream.calls).toHaveLength(requests);
  await advance(1);
  requests++;
  expect(upstream.calls).toHaveLength(requests);
  expect(service.lookup('nodejs')).toEqual({ text: 'Recovered', notice: STALE_NOTICE });

  await advance(1 * MINUTE_MS - 1);
  expect(upstream.calls).toHaveLength(requests);
  await advance(1);
  requests++;
  expect(upstream.calls).toHaveLength(requests);
  expect(service.lookup('nodejs')).toEqual({ text: 'Recovered', notice: STALE_NOTICE });

  await advance(2 * MINUTE_MS - 1);
  expect(upstream.calls).toHaveLength(requests);
  await advance(1);
  requests++;
  expect(upstream.calls).toHaveLength(requests);
  expect(service.lookup('nodejs')).toEqual({ text: 'Refreshed' });
});

it('recovers through transient errors without starting a second concurrent request', async () => {
  answer(
    new Response('bad', { status: 502 }),
    new Response('bad', { status: 503 }),
    await policyArchive(['nodejs']),
  );
  const service = getPolicyService();
  const pending = service.refresh();
  expect(service.refresh()).toBe(pending);
  await advance(30_000);
  await pending;
  expect(service.lookup('nodejs')).toEqual({ text: 'Example policy.' });
  expect(upstream.calls).toHaveLength(3);
  expect(vi.getTimerCount()).toBe(0);
});

it('bounds retries by one deadline while concurrent catalog calls keep working', async () => {
  upstream.route({ match: ARCHIVE_URL, respond: silent });
  const service = getPolicyService();
  const pending = service.refresh();
  await advance(44_999);
  expect(service.refresh()).toBe(pending);
  const replies = await Promise.all(
    ['nodejs', 'ubuntu', 'python'].map((product) => callTool(getProductTool, { product })),
  );
  expect(replies.map(({ data }) => data.product?.name)).toEqual(['nodejs', 'ubuntu', 'python']);
  for (const { data, text } of replies) {
    expect(data.product?.policy_text).toBeNull();
    expect(data.notice?.split('\n').at(-1)).toBe(UNLOADED_NOTICE);
    expect(readMarkdown([text])[0]).toContain(UNLOADED_NOTICE);
  }
  await advance(1);
  await pending;
  expect(upstream.calls.map(({ request }) => request.signal.aborted)).toEqual([true, true]);
  expect(vi.getTimerCount()).toBe(0);
  expect(service.lookup('nodejs')).toEqual({ text: null, notice: UNLOADED_NOTICE });
});

it('makes start() idempotent and arms no timer on failed direct refresh()', async () => {
  answer(await policyArchive(['nodejs']));
  const started = getPolicyService();
  started.start();
  started.start();
  await settle();
  expect(upstream.calls).toHaveLength(1);
  expect(vi.getTimerCount()).toBe(1);
  started.start();
  await settle();
  expect(upstream.calls).toHaveLength(1);
  expect(vi.getTimerCount()).toBe(1);
  await started.stop();

  const direct = initPolicyService();
  answer(new Response('gone', { status: 404 }));
  await direct.refresh();
  expect(upstream.calls).toHaveLength(2);
  expect(vi.getTimerCount()).toBe(0);
  await advance(2 * DAY_MS);
  expect(upstream.calls).toHaveLength(2);
});

it.each(['in-flight', 'between-retries', 'loaded', 'failed'] as const)(
  'stop() clears timers (%s) and blocks later start() and refresh()',
  async (phase) => {
    if (phase === 'in-flight') {
      upstream.route({ match: ARCHIVE_URL, respond: silent });
    } else if (phase === 'between-retries') {
      answer(new Response('bad', { status: 502 }), await policyArchive(['nodejs']));
    } else if (phase === 'loaded') {
      answer(await policyArchive(['nodejs']));
    } else {
      answer(new Response('gone', { status: 404 }));
    }

    const service = getPolicyService();
    service.start();
    await settle();
    expect(vi.getTimerCount()).toBeGreaterThan(0);

    await service.stop();
    expect(vi.getTimerCount()).toBe(0);
    service.start();
    await service.refresh();
    expect(vi.getTimerCount()).toBe(0);
    await advance(2 * DAY_MS);
    expect(upstream.calls).toHaveLength(1);
  },
);

it('blocks start() and refresh() after stop() before any load begins', async () => {
  answer(await policyArchive(['nodejs']));
  const service = getPolicyService();
  await service.stop();
  service.start();
  await service.refresh();
  expect(vi.getTimerCount()).toBe(0);
  await advance(2 * DAY_MS);
  expect(upstream.calls).toHaveLength(0);
});

it('rejects invalid gzip, checksum, truncation and ambiguous or empty pages', async () => {
  const tar = gunzipSync(await (await policyArchive(['ubuntu'])).arrayBuffer());
  const bad = Buffer.from(tar);
  bad[0] = 0;
  for (const response of [
    new Response('garbage'),
    new Response(gzipSync(bad)),
    new Response(gzipSync(tar.subarray(0, 600))),
    await policyArchive([]),
    await policyArchive(['ubuntu', 'ubuntu']),
    await policyArchive(['../other']),
    await policyArchive(['nodejs'], '{: .note }'),
    await policyArchive(['nodejs'], '{% include'),
  ])
    await expect(readPolicyArchive(response)).rejects.toThrow();
});

it('rejects archives over either transfer or expansion limit', async () => {
  await expect(
    readPolicyArchive(new Response(new Uint8Array(8 * 1024 * 1024 + 1))),
  ).rejects.toThrow('archive');
  const tar = gunzipSync(await (await policyArchive(['ubuntu'])).arrayBuffer());
  const padded = Buffer.alloc(32 * 1024 * 1024 + 512);
  tar.copy(padded);
  await expect(readPolicyArchive(new Response(gzipSync(padded)))).rejects.toThrow('decode');
});

it('arms no background timer on direct refresh(), accepts an exact 80% refresh, and makes zero requests per tool call', async () => {
  answer(
    await policyArchive(['ubuntu', 'nodejs', 'python', 'debian', 'redis'], 'v1'),
    await policyArchive(['ubuntu', 'nodejs', 'python', 'debian'], 'v2'),
  );
  const service = getPolicyService();
  await service.refresh();
  expect(vi.getTimerCount()).toBe(0);
  expect(upstream.calls).toHaveLength(1);

  for (const product of ['ubuntu', 'python', 'redis']) {
    const { data, text } = await callTool(getProductTool, { product, include_ended: true });
    expect(data.product?.policy_text).toBe('v1');
    expect(data.notice).toBeUndefined();
    expect(readMarkdown([text])[0]).toContain('v1');
  }
  expect(upstream.calls).toHaveLength(1);

  await advance(2 * DAY_MS);
  expect(upstream.calls).toHaveLength(1);

  await service.refresh();
  expect(vi.getTimerCount()).toBe(0);
  expect(service.lookup('ubuntu')).toEqual({ text: 'v2' });
  expect(upstream.calls).toHaveLength(2);
});

it('throws when getPolicyService() is called before initPolicyService()', async () => {
  vi.resetModules();
  const fresh = await import('@/services/snapshot/policy-service.js');
  expect(() => fresh.getPolicyService()).toThrow('not initialized');
  const created = fresh.initPolicyService();
  expect(fresh.getPolicyService()).toBe(created);
});
