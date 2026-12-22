/**
 * @fileoverview Puts the frozen catalog behind the server's own snapshot service, through a fake
 * upstream, for tests of code that calls `getSnapshotService()`.
 * @module tests/helpers/loaded-service
 */

import { createFetchMock } from '@cyanheads/mcp-ts-core/testing';
import { initSnapshotService, type SnapshotService } from '@/services/snapshot/snapshot-service.js';
import { CATALOG_URL, catalogText, NOW } from './catalog.js';

/**
 * Initializes the shared snapshot service on the fixed clock and loads a catalog into it, the fixture
 * unless `body` is another. The fake upstream is gone when this resolves. Call `stop()` on the service
 * in `afterAll`.
 */
export async function loadSnapshotService(body = catalogText()): Promise<SnapshotService> {
  const upstream = createFetchMock([
    { match: CATALOG_URL, respond: new Response(body, { headers: { etag: 'W/"1"' } }) },
  ]);
  upstream.install();
  try {
    const service = initSnapshotService({ now: () => new Date(NOW) });
    service.start();
    await service.getSnapshot(new AbortController().signal);
    return service;
  } finally {
    upstream.restore();
  }
}
