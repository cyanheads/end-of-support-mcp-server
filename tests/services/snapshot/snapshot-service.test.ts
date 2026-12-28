/**
 * @fileoverview Tests for loading, revalidating, and serving the catalog. Only `fetch` and the clock
 * are faked: retries, parsing, and indexing are the real ones.
 * @module tests/services/snapshot/snapshot-service.test
 */

import { JsonRpcErrorCode } from '@cyanheads/mcp-ts-core/errors';
import type { FetchMockResponder } from '@cyanheads/mcp-ts-core/testing';
import { logger } from '@cyanheads/mcp-ts-core/utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SnapshotService } from '@/services/snapshot/snapshot-service.js';
import { CATALOG_URL, type CatalogBody, catalogBody, NOW } from '../../helpers/catalog.js';
import {
  advance,
  answer,
  refused,
  settle,
  silent,
  upstream,
} from '../../helpers/scripted-upstream.js';

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const MEGABYTE = 1024 * 1024;

/** Attempts of one load whose failures are worth retrying at once. */
const ATTEMPTS = 3;
/** Longer than both pauses between those attempts. */
const ATTEMPT_PAUSES = 4 * SECOND;

const UNAVAILABLE = {
  code: JsonRpcErrorCode.ServiceUnavailable,
  data: { reason: 'snapshot_unavailable' },
};

/** The first products of the fixture, enough to be a catalog and quick to index. */
function sample(size = 20): CatalogBody {
  const body = structuredClone({ ...catalogBody(), result: catalogBody().result.slice(0, size) });
  return { ...body, total: size };
}

/** A sample in which the first `bad` products have no label. */
function sampleWithBad(size: number, bad: number) {
  const body = sample(size);
  return {
    ...body,
    result: body.result.map((product, i) => (i < bad ? { ...product, label: null } : product)),
  };
}

const ok = (body: unknown, etag = 'W/"first"') => Response.json(body, { headers: { etag } });
const notModified = () => new Response(null, { status: 304 });
const serverError = () => new Response('upstream broke', { status: 500 });
const html = () =>
  new Response('<!doctype html><title>Be right back</title>', {
    headers: { 'content-type': 'text/html' },
  });
const truncated = () => new Response(JSON.stringify(sample()).slice(0, 5000));

const services: SnapshotService[] = [];

/** Answers every request that no {@link answer} is left for. */
function answerAlways(respond: FetchMockResponder) {
  upstream.route({ match: CATALOG_URL, respond });
}

function createService(): SnapshotService {
  const service = new SnapshotService({ now: () => new Date() });
  services.push(service);
  return service;
}

async function startAndSettle(): Promise<SnapshotService> {
  const service = createService();
  service.start();
  await settle();
  return service;
}

/** Calls as a client with no deadline of its own. */
const call = (service: SnapshotService) => service.getSnapshot(new AbortController().signal);

/** Follows a call without waiting for it, so a test can check that it is still open. */
function track<T>(promise: Promise<T>) {
  const state: { error?: unknown; settled: boolean; value?: T } = { settled: false };
  promise.then(
    (value) => Object.assign(state, { settled: true, value }),
    (error: unknown) => Object.assign(state, { settled: true, error }),
  );
  return state;
}

const conditionOf = (request: number) =>
  upstream.calls[request]?.request.headers.get('if-none-match');

const minutesAfterStart = (minutes: number) =>
  new Date(Date.parse(NOW) + minutes * MINUTE).toISOString();

beforeEach(() => {
  vi.useFakeTimers({ now: new Date(NOW), toFake: ['setTimeout', 'clearTimeout', 'Date'] });
  // The pauses between attempts are jittered. The middle of the range makes them 1 s and 2 s.
  vi.spyOn(Math, 'random').mockReturnValue(0.5);
  upstream.install();
});

afterEach(async () => {
  await Promise.all(services.splice(0).map((service) => service.stop()));
  upstream.restore();
  upstream.reset();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe('a load', () => {
  it('requests the catalog once and serves it', async () => {
    answer(ok(sample()));
    const service = await startAndSettle();

    const { index, lastCheckedAt, refreshFailed } = await call(service);
    expect(index.products).toHaveLength(20);
    expect(index.generatedAt).toBe('2026-12-22T00:08:37+00:00');
    expect(lastCheckedAt).toBe('2026-12-22T12:00:00.000Z');
    expect(refreshFailed).toBe(false);
    expect(upstream.calls).toHaveLength(1);
    expect(upstream.calls[0]?.request.method).toBe('GET');
    expect(conditionOf(0)).toBeNull();
  });

  it('reports each state it goes through', async () => {
    answer(ok(sample()));
    const service = createService();
    const nothing = {
      generatedAt: null,
      lastCheckedAt: null,
      lastFailure: null,
      productCount: 0,
      skippedProducts: [],
    };
    expect(service.getStatus()).toEqual({ ...nothing, isLoading: false });

    service.start();
    expect(service.getStatus()).toEqual({ ...nothing, isLoading: true });

    await settle();
    expect(service.getStatus()).toEqual({
      generatedAt: '2026-12-22T00:08:37+00:00',
      isLoading: false,
      lastCheckedAt: '2026-12-22T12:00:00.000Z',
      lastFailure: null,
      productCount: 20,
      skippedProducts: [],
    });
  });

  it.each([
    ['a 500', serverError],
    ['an HTML page with status 200', html],
    ['truncated JSON with status 200', truncated],
  ])('tries again at once after %s', async (_, broken) => {
    answer(broken(), ok(sample()));
    const service = await startAndSettle();
    expect(service.getStatus().isLoading).toBe(true);

    await advance(SECOND);
    expect(service.getStatus()).toMatchObject({ productCount: 20, lastFailure: null });
    expect(upstream.calls).toHaveLength(2);
  });

  it('gives up after three attempts and records why', async () => {
    answerAlways(serverError());
    const service = await startAndSettle();
    await advance(ATTEMPT_PAUSES);

    expect(upstream.calls).toHaveLength(ATTEMPTS);
    expect(service.getStatus()).toMatchObject({
      isLoading: false,
      productCount: 0,
      lastFailure: { at: '2026-12-22T12:00:03.000Z', message: expect.stringContaining('500') },
    });
  });

  it('gives up 45 seconds after it began when upstream never answers', async () => {
    answerAlways(silent);
    const service = await startAndSettle();

    await advance(45 * SECOND - 1);
    expect(service.getStatus().isLoading).toBe(true);
    await advance(1);
    expect(service.getStatus()).toMatchObject({
      isLoading: false,
      lastFailure: { at: '2026-12-22T12:00:45.000Z' },
    });
    expect(upstream.calls.map(({ request }) => request.signal.aborted)).toEqual([true, true]);
  });
});

describe('reading the response', () => {
  it('skips a product it cannot read and names it', async () => {
    const body = sampleWithBad(20, 1);
    answer(ok(body));
    const service = await startAndSettle();

    const { index } = await call(service);
    expect(index.byName.has('adonisjs')).toBe(false);
    expect(index.byName.has('akeneo-pim')).toBe(true);
    expect(service.getStatus()).toMatchObject({
      productCount: 19,
      skippedProducts: [{ name: 'adonisjs', problem: expect.stringContaining('label') }],
      lastFailure: null,
    });
  });

  it('gives the position of a product whose name is unreadable too', async () => {
    const body = sample();
    answer(ok({ ...body, result: [...body.result, 'not a product'] }));
    const service = await startAndSettle();
    expect(service.getStatus().skippedProducts).toMatchObject([{ name: '#20' }]);
  });

  it('skips a product when only one of its releases is malformed', async () => {
    const body = sample();
    const [first] = body.result;
    if (first?.releases[0]) first.releases[0].releaseDate = 'last spring';
    answer(ok(body));
    const service = await startAndSettle();
    expect(service.getStatus()).toMatchObject({
      productCount: 19,
      skippedProducts: [{ name: 'adonisjs', problem: expect.stringContaining('releaseDate') }],
    });
  });

  it('accepts a catalog in which exactly 5% of the products are bad', async () => {
    answer(ok(sampleWithBad(100, 5)));
    const service = await startAndSettle();
    expect(service.getStatus()).toMatchObject({ productCount: 95, lastFailure: null });
  });

  it.each([
    ['6% of the products are bad', () => sampleWithBad(100, 6)],
    ['every product is bad', () => sampleWithBad(20, 20)],
    ['there are no products', () => ({ ...sample(), result: [] })],
    ['the build time is missing', () => ({ ...sample(), generated_at: undefined })],
    ['the build time is not a time', () => ({ ...sample(), generated_at: 'today' })],
    ['the schema version is missing', () => ({ ...sample(), schema_version: undefined })],
    ['the products are not a list', () => ({ ...sample(), result: { nginx: {} } })],
    ['the body is null', () => null],
  ])('refuses the load, without asking again at once, when %s', async (_, body) => {
    answerAlways(ok(body()));
    const service = await startAndSettle();
    await advance(ATTEMPT_PAUSES);

    expect(upstream.calls).toHaveLength(1);
    expect(service.getStatus()).toMatchObject({ isLoading: false, productCount: 0 });
    expect(service.getStatus().lastFailure).not.toBeNull();
  });

  it('stops reading a body over 32 MB, without asking again at once', async () => {
    let sentBytes = 0;
    let wasCanceled = false;
    const chunk = new Uint8Array(MEGABYTE).fill(0x20);
    answerAlways(
      () =>
        new Response(
          new ReadableStream({
            pull(controller) {
              sentBytes += chunk.byteLength;
              if (sentBytes > 64 * MEGABYTE) controller.close();
              else controller.enqueue(chunk);
            },
            cancel() {
              wasCanceled = true;
            },
          }),
        ),
    );
    const service = await startAndSettle();
    await vi.waitFor(() => expect(service.getStatus().isLoading).toBe(false));
    await advance(ATTEMPT_PAUSES);

    expect(service.getStatus().lastFailure).toMatchObject({
      message: expect.stringContaining('32 MB'),
    });
    expect(upstream.calls).toHaveLength(1);
    expect(wasCanceled).toBe(true);
    expect(sentBytes).toBeLessThan(40 * MEGABYTE);
  });

  it('takes a body of exactly 32 MB, characters split between chunks included', async () => {
    const body = sample();
    const [first] = body.result;
    if (first) first.label = 'Ädönis 日本';
    const text = new TextEncoder().encode(JSON.stringify(body));
    const padded = new Uint8Array(32 * MEGABYTE).fill(0x20);
    padded.set(text);
    const split = text.indexOf(0xe6) + 1;
    answer(
      () =>
        new Response(
          new ReadableStream({
            start(controller) {
              controller.enqueue(padded.subarray(0, split));
              controller.enqueue(padded.subarray(split));
              controller.close();
            },
          }),
        ),
    );
    const service = await startAndSettle();
    await vi.waitFor(() => expect(service.getStatus().isLoading).toBe(false));
    expect(service.getStatus()).toMatchObject({ productCount: 20, lastFailure: null });
    expect((await call(service)).index.byName.get('adonisjs')?.label).toBe('Ädönis 日本');
  });

  it('takes fields and values it has never seen, and drops the fields', async () => {
    const body = sample();
    const [first, ...others] = body.result;
    const result = [
      {
        ...first,
        category: 'quantum',
        tags: ['brand-new'],
        identifiers: [{ type: 'swhid', id: 'swh:1:rel:0', extra: 1 }],
        homepage: 'https://example.com',
        releases: first?.releases.map((release) => ({ ...release, isArchived: false })),
      },
      ...others,
    ];
    answer(ok({ ...body, result, next: null }));
    const service = await startAndSettle();

    const product = (await call(service)).index.byName.get('adonisjs');
    expect(product).toMatchObject({
      category: 'quantum',
      tags: ['brand-new'],
      identifiers: [{ type: 'swhid', id: 'swh:1:rel:0' }],
    });
    expect(product).not.toHaveProperty('homepage');
    expect(product?.cycles[0]).not.toHaveProperty('isArchived');
    expect(service.getStatus().skippedProducts).toEqual([]);
  });

  it('serves a new major schema version and logs a warning', async () => {
    const warning = vi.spyOn(logger, 'warning');
    answer(ok({ ...sample(), schema_version: '2.0.0' }));
    const service = await startAndSettle();

    expect(service.getStatus()).toMatchObject({ productCount: 20, lastFailure: null });
    expect(warning).toHaveBeenCalledExactlyOnceWith(
      expect.stringContaining('schema version'),
      expect.objectContaining({ extra: { schemaVersion: '2.0.0' } }),
    );
  });

  it('says nothing about a new minor schema version', async () => {
    const warning = vi.spyOn(logger, 'warning');
    answer(ok({ ...sample(), schema_version: '1.9.0' }));
    const service = await startAndSettle();
    expect(service.getStatus().productCount).toBe(20);
    expect(warning).not.toHaveBeenCalled();
  });
});

describe('a call before the first copy', () => {
  it('waits for the running load', async () => {
    let respond = (_: Response) => {};
    answer(
      () =>
        new Promise((done) => {
          respond = done;
        }),
    );
    const service = await startAndSettle();
    const waiting = track(call(service));
    await advance(9 * SECOND);
    expect(waiting.settled).toBe(false);

    respond(ok(sample()));
    await settle();
    expect(waiting.value?.index.products).toHaveLength(20);
  });

  it('gives up after 10 seconds while the load goes on', async () => {
    let respond = (_: Response) => {};
    answer(
      () =>
        new Promise((done) => {
          respond = done;
        }),
    );
    const service = await startAndSettle();
    const waiting = track(call(service));

    await advance(10 * SECOND - 1);
    expect(waiting.settled).toBe(false);
    await advance(1);
    expect(waiting.error).toMatchObject(UNAVAILABLE);
    expect(service.getStatus().isLoading).toBe(true);

    respond(ok(sample()));
    await settle();
    await expect(call(service)).resolves.toMatchObject({ refreshFailed: false });
    expect(upstream.calls).toHaveLength(1);
  });

  it('fails as soon as the load does', async () => {
    answer(refused());
    const service = createService();
    service.start();
    await expect(call(service)).rejects.toMatchObject(UNAVAILABLE);
    expect(vi.getMockedSystemTime()).toEqual(new Date(NOW));
  });

  it('shares one load between everyone who waits', async () => {
    answer(ok(sample()));
    const service = createService();
    service.start();
    const served = await Promise.all(Array.from({ length: 25 }, () => call(service)));

    expect(new Set(served.map(({ index }) => index)).size).toBe(1);
    expect(upstream.calls).toHaveLength(1);
  });

  it('starts a load itself when none was started', async () => {
    answer(ok(sample()));
    await expect(call(createService())).resolves.toMatchObject({ refreshFailed: false });
  });

  it('fails without a request while the last failure is 30 seconds old or less', async () => {
    answer(refused());
    const service = await startAndSettle();
    await expect(call(service)).rejects.toMatchObject(UNAVAILABLE);
    await advance(30 * SECOND);
    await expect(call(service)).rejects.toMatchObject(UNAVAILABLE);
    expect(upstream.calls).toHaveLength(1);
  });

  it('starts a load once the last failure is over 30 seconds old', async () => {
    answer(refused(), ok(sample()));
    const service = await startAndSettle();
    await advance(30 * SECOND + 1);
    await expect(call(service)).resolves.toMatchObject({ refreshFailed: false });
    expect(upstream.calls).toHaveLength(2);
  });

  it('leaves no timer behind but the daily one', async () => {
    answer(ok(sample()));
    const service = createService();
    service.start();
    await Promise.all([call(service), call(service)]);
    expect(vi.getTimerCount()).toBe(1);
  });
});

describe("a caller's abort", () => {
  it('ends only that wait, never the load', async () => {
    let respond = (_: Response) => {};
    answer(
      () =>
        new Promise((done) => {
          respond = done;
        }),
    );
    const service = await startAndSettle();
    const caller = new AbortController();
    const leaving = track(service.getSnapshot(caller.signal));
    const staying = track(call(service));

    const reason = new Error('the client hung up');
    caller.abort(reason);
    await settle();
    expect(leaving.error).toBe(reason);
    expect(staying.settled).toBe(false);
    expect(upstream.calls[0]?.request.signal.aborted).toBe(false);

    respond(ok(sample()));
    await settle();
    expect(staying.value?.index.products).toHaveLength(20);
    expect(upstream.calls).toHaveLength(1);
  });

  it('before the call starts nothing', async () => {
    const service = createService();
    const reason = new Error('already gone');
    await expect(service.getSnapshot(AbortSignal.abort(reason))).rejects.toBe(reason);
    expect(upstream.calls).toHaveLength(0);
  });
});

describe('retries in the background', () => {
  it('come 1, 2, 5, and 10 minutes apart, then every 30', async () => {
    answerAlways(refused());
    await startAndSettle();
    let requests = 1;
    for (const minutes of [1, 2, 5, 10, 30, 30, 30]) {
      await advance(minutes * MINUTE - 1);
      expect(upstream.calls, `just before ${minutes} minutes`).toHaveLength(requests);
      await advance(1);
      requests++;
      expect(upstream.calls, `after ${minutes} minutes`).toHaveLength(requests);
    }
  });

  it('keep their schedule when a load that a call started fails', async () => {
    answerAlways(refused());
    const service = await startAndSettle();
    await advance(40 * SECOND);
    await expect(call(service)).rejects.toMatchObject(UNAVAILABLE);
    expect(upstream.calls).toHaveLength(2);

    await advance(20 * SECOND);
    expect(upstream.calls, 'the first retry, one minute after the start').toHaveLength(3);
    await advance(2 * MINUTE - 1);
    expect(upstream.calls).toHaveLength(3);
    await advance(1);
    expect(upstream.calls, 'the second retry, two minutes later').toHaveLength(4);
  });

  it('end when a load that a call started succeeds', async () => {
    answer(refused(), ok(sample()));
    answerAlways(notModified());
    const service = await startAndSettle();
    await advance(40 * SECOND);
    await call(service);

    await advance(DAY - 1);
    expect(upstream.calls).toHaveLength(2);
    await advance(1);
    expect(upstream.calls).toHaveLength(3);
  });

  it('recover from a failed first load', async () => {
    answer(refused(), ok(sample()));
    const service = await startAndSettle();
    expect(service.getStatus().lastFailure).toMatchObject({ at: '2026-12-22T12:00:00.000Z' });

    await advance(MINUTE);
    await expect(call(service)).resolves.toMatchObject({
      lastCheckedAt: minutesAfterStart(1),
      refreshFailed: false,
    });
    expect(service.getStatus().lastFailure).toBeNull();
  });
});

describe('the daily refresh', () => {
  it('sends the weak ETag back, and a 304 changes only the time of the check', async () => {
    answer(ok(sample(), 'W/"abc123"'), notModified(), notModified());
    const service = await startAndSettle();
    const before = await call(service);

    await advance(DAY - 1);
    expect(upstream.calls).toHaveLength(1);
    await advance(1);
    expect(conditionOf(1)).toBe('W/"abc123"');
    const after = await call(service);
    expect(after.index).toBe(before.index);
    expect(after).toMatchObject({
      lastCheckedAt: '2026-12-23T12:00:00.000Z',
      refreshFailed: false,
    });

    await advance(DAY);
    expect(conditionOf(2), 'the ETag outlives a 304').toBe('W/"abc123"');
  });

  it('swaps in a new copy and its ETag', async () => {
    const newer = { ...sample(30), generated_at: '2026-12-23T00:08:11+00:00' };
    answer(ok(sample(), 'W/"old"'), ok(newer, 'W/"new"'), notModified());
    const service = await startAndSettle();
    const before = await call(service);

    await advance(DAY);
    const after = await call(service);
    expect(after.index.generatedAt).toBe('2026-12-23T00:08:11+00:00');
    expect(after.index.products).toHaveLength(30);
    expect(before.index.products, 'a call in progress keeps the copy it got').toHaveLength(20);

    await advance(DAY);
    expect(conditionOf(2)).toBe('W/"new"');
  });

  it('asks without a condition when upstream sent no ETag', async () => {
    answer(Response.json(sample()), Response.json(sample()));
    const service = await startAndSettle();
    await advance(DAY);
    expect(conditionOf(1)).toBeNull();
    expect(service.getStatus()).toMatchObject({ lastCheckedAt: '2026-12-23T12:00:00.000Z' });
  });

  it('never makes a call wait', async () => {
    answer(ok(sample()), silent);
    const service = await startAndSettle();
    await advance(DAY);
    expect(service.getStatus().isLoading).toBe(true);
    await expect(call(service)).resolves.toMatchObject({
      lastCheckedAt: '2026-12-22T12:00:00.000Z',
      refreshFailed: false,
    });
  });

  it('keeps serving through failures, says so, and recovers', async () => {
    answer(ok(sample()), refused(), refused(), notModified(), refused(), notModified());
    const service = await startAndSettle();
    const { index } = await call(service);

    await advance(DAY);
    await expect(call(service)).resolves.toEqual({
      index,
      lastCheckedAt: '2026-12-22T12:00:00.000Z',
      refreshFailed: true,
      skippedProducts: [],
    });
    expect(service.getStatus().lastFailure).toMatchObject({ at: '2026-12-23T12:00:00.000Z' });

    await advance(MINUTE);
    expect((await call(service)).refreshFailed, 'the retry after 1 minute fails too').toBe(true);
    await advance(2 * MINUTE);
    await expect(call(service)).resolves.toEqual({
      index,
      lastCheckedAt: '2026-12-23T12:03:00.000Z',
      refreshFailed: false,
      skippedProducts: [],
    });

    await advance(DAY);
    expect((await call(service)).refreshFailed).toBe(true);
    await advance(MINUTE);
    expect((await call(service)).refreshFailed, 'the schedule began again at 1 minute').toBe(false);
  });

  it('keeps the old copy when the new one has 6% bad products', async () => {
    answer(ok(sample()), ok(sampleWithBad(100, 6), 'W/"bad"'), notModified());
    const service = await startAndSettle();
    const { index } = await call(service);

    await advance(DAY);
    expect(await call(service)).toMatchObject({ refreshFailed: true });
    expect((await call(service)).index).toBe(index);
    expect(service.getStatus().skippedProducts).toEqual([]);

    await advance(MINUTE);
    expect(conditionOf(2), 'the ETag still belongs to the copy it serves').toBe('W/"first"');
  });

  it('keeps the old copy when the new one has lost over a fifth of the products', async () => {
    answer(ok(sample(20)), ok(sample(15), 'W/"small"'), notModified());
    const service = await startAndSettle();
    const { index } = await call(service);

    await advance(DAY);
    expect(await call(service)).toMatchObject({ refreshFailed: true });
    expect((await call(service)).index).toBe(index);
    expect(service.getStatus()).toMatchObject({
      productCount: 20,
      lastFailure: { message: expect.stringContaining('fewer products') },
    });
    expect(upstream.calls, 'the same body would be refused again').toHaveLength(2);

    await advance(MINUTE);
    expect(conditionOf(2), 'the ETag still belongs to the copy it serves').toBe('W/"first"');
  });

  it('takes a copy that has lost exactly a fifth of the products', async () => {
    answer(ok(sample(20)), ok(sample(16), 'W/"small"'));
    const service = await startAndSettle();
    await advance(DAY);
    expect(service.getStatus()).toMatchObject({ productCount: 16, lastFailure: null });
  });
});

describe('stop()', () => {
  it.each<[string, FetchMockResponder[]]>([
    ['during a load', [silent]],
    ['between two attempts', [serverError()]],
    ['after a load', [ok(sample())]],
    ['after a failed load', [refused()]],
  ])('%s leaves no timer and asks for nothing more', async (_, responses) => {
    answer(...responses);
    const service = await startAndSettle();
    expect(vi.getTimerCount()).toBeGreaterThan(0);

    await service.stop();
    expect(vi.getTimerCount()).toBe(0);
    await advance(2 * DAY);
    expect(upstream.calls).toHaveLength(1);
    expect(service.getStatus().isLoading).toBe(false);
  });

  it('aborts the request and releases whoever waits', async () => {
    answer(silent);
    const service = await startAndSettle();
    const waiting = track(call(service));

    await service.stop();
    await settle();
    expect(upstream.calls[0]?.request.signal.aborted).toBe(true);
    expect(waiting.error).toMatchObject(UNAVAILABLE);
    expect(service.getStatus().lastFailure, 'a shutdown is not a failure').toBeNull();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('keeps a later call from starting a load', async () => {
    const service = createService();
    await service.stop();
    await expect(call(service)).rejects.toMatchObject(UNAVAILABLE);
    expect(upstream.calls).toHaveLength(0);
  });
});

describe('checkedOn()', () => {
  it.each([
    ['2026-12-22T00:00:00Z', '2026-12-22'],
    ['2026-12-22T23:59:59.999Z', '2026-12-22'],
    ['2026-12-22T23:30:00-05:00', '2026-12-23'],
    ['2026-12-22T01:00:00+09:00', '2026-12-21'],
  ])('reads %s as the UTC day %s', (instant, day) => {
    const service = new SnapshotService({ now: () => new Date(instant) });
    expect(service.checkedOn()).toBe(day);
  });
});

describe('the shared service', () => {
  it('is the one that was initialized, and is missing before that', async () => {
    vi.resetModules();
    const fresh = await import('@/services/snapshot/snapshot-service.js');
    expect(() => fresh.getSnapshotService()).toThrow('not initialized');
    const service = fresh.initSnapshotService({ now: () => new Date(NOW) });
    expect(fresh.getSnapshotService()).toBe(service);
    expect(fresh.getSnapshotService().checkedOn()).toBe('2026-12-22');
  });
});
