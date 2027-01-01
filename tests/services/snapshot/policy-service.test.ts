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
import { advance, silent, upstream } from '../../helpers/scripted-upstream.js';
import { callTool } from '../../helpers/tool-calls.js';

const DAY_MS = 86_400_000;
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
  expect(missing.data.notice).toContain('Policy text is unavailable');
  expect(missing.text).toContain('Policy text is unavailable');
  expect(upstream.calls).toHaveLength(1);
});

it('answers from the catalog during a stalled first load and aborts it at shutdown', async () => {
  upstream.route({ match: ARCHIVE_URL, respond: silent });
  const service = getPolicyService();
  service.start();
  const found = await callTool(getProductTool, { product: 'python', include_ended: true });
  expect(found.data.product?.policy_text).toBeNull();
  expect(found.data.total).toBe(23);
  expect(found.text).toContain('Policy text is unavailable');
  for (const product of ['Zoom', 'Java 17']) {
    const miss = await callTool(getProductTool, { product });
    expect(miss.data.product).toBeUndefined();
    expect(miss.text).not.toContain('Policy text');
  }
  await service.stop();
  expect(upstream.calls[0]?.request.signal.aborted).toBe(true);
  await advance(DAY_MS);
  expect(upstream.calls).toHaveLength(1);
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
  for (let day = 1; day <= 3; day++) {
    await advance(DAY_MS);
    const { data, text } = await callTool(getProductTool, { product: 'ubuntu' });
    expect(data.product?.policy_text).toBe('First');
    expect(data.notice).toContain('Policy text could not be refreshed');
    expect(text).toContain('Policy text could not be refreshed');
    expect(upstream.calls).toHaveLength(day + 1);
  }
  await advance(DAY_MS);
  expect(service.lookup('ubuntu')).toEqual({ text: 'New' });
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
    expect(text).toContain('Policy text is unavailable');
  }
  await advance(1);
  await pending;
  expect(upstream.calls.map(({ request }) => request.signal.aborted)).toEqual([true, true]);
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
