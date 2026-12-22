/**
 * @fileoverview An upstream that answers as each test scripts it, and the means to let the snapshot
 * service run on fake timers. Vitest loads this once for each test file, so every file has its own.
 * @module tests/helpers/scripted-upstream
 */

import { createFetchMock, type FetchMockResponder } from '@cyanheads/mcp-ts-core/testing';
import { vi } from 'vitest';
import { CATALOG_URL } from './catalog.js';

/** Install it before each test, and restore and reset it after. */
export const upstream = createFetchMock();

/** Answers the next requests in order. A request beyond them fails as unhandled. */
export function answer(...responses: FetchMockResponder[]) {
  upstream.route(...responses.map((respond) => ({ match: CATALOG_URL, once: true, respond })));
}

/** Fails without being retried at once, so one load is one request. */
export const refused = () => new Response('gone', { status: 404 });

/** Never answers, and fails the way `fetch` does once the request is aborted. */
export const silent: FetchMockResponder = (request) =>
  new Promise((_, reject) => {
    request.signal.addEventListener('abort', () => reject(request.signal.reason), { once: true });
  });

/** Lets everything that is ready finish, without moving the clock. */
export async function settle() {
  for (let turn = 0; turn < 20; turn++) await new Promise((done) => setImmediate(done));
}

/** Moves the fake clock on, and lets what that started finish. */
export async function advance(ms: number) {
  await vi.advanceTimersByTimeAsync(ms);
  await settle();
}
