/**
 * @fileoverview Loaded into a server process before its entry point, so the process never reaches the
 * network: the frozen catalog and a small policy archive answer its two requests.
 * With `FAKE_UPSTREAM=down` the catalog is unavailable.
 * @module tests/helpers/fake-upstream.preload
 */

import { createFetchMock } from '@cyanheads/mcp-ts-core/testing';
import { CATALOG_URL, catalogText } from './catalog.js';
import { ARCHIVE_URL, policyArchive } from './policy-archive.js';

createFetchMock([
  { match: ARCHIVE_URL, respond: await policyArchive(['nodejs']) },
  {
    match: CATALOG_URL,
    respond: () =>
      process.env.FAKE_UPSTREAM === 'down'
        ? new Response('gone', { status: 404 })
        : new Response(catalogText(), { headers: { etag: 'W/"1"' } }),
  },
]).install();
