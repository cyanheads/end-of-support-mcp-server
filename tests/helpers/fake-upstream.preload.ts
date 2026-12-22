/**
 * @fileoverview Loaded into a server process before its entry point, so the process never reaches the
 * network: the frozen catalog answers the one request the server makes, and any other request fails.
 * With `FAKE_UPSTREAM=down` the catalog is not there either.
 * @module tests/helpers/fake-upstream.preload
 */

import { createFetchMock } from '@cyanheads/mcp-ts-core/testing';
import { CATALOG_URL, catalogText } from './catalog.js';

createFetchMock([
  {
    match: CATALOG_URL,
    respond: () =>
      process.env.FAKE_UPSTREAM === 'down'
        ? new Response('gone', { status: 404 })
        : new Response(catalogText(), { headers: { etag: 'W/"1"' } }),
  },
]).install();
