/**
 * @fileoverview The frozen upstream catalog and the fixed clock every test runs on. The fixture is the
 * unmodified `products/full` response of 2026-12-22, decompressed and indexed once per test file.
 * @module tests/helpers/catalog
 */

import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { buildSnapshotIndex } from '@/services/snapshot/snapshot-index.js';
import type { Product, SnapshotIndex } from '@/services/snapshot/snapshot-types.js';
import { parseCatalog, type UpstreamProduct } from '@/services/snapshot/upstream-schema.js';

/** The instant tests run at. The fixture was built twelve hours earlier. */
export const NOW = '2026-12-22T12:00:00Z';

/** {@link NOW} as a check date. */
export const TODAY = '2026-12-22';

/** The API endpoint for the release catalog. */
export const CATALOG_URL = 'https://endoflife.date/api/v1/products/full';

/** The upstream response, before the server reads it. */
export interface CatalogBody {
  generated_at: string;
  result: UpstreamProduct[];
  schema_version: string;
  total: number;
}

const FIXTURE = new URL('../fixtures/products-full.2026-12-22.json.gz', import.meta.url);

/** Runs `make` on the first call and returns the same value from then on. */
function once<T>(make: () => T): () => T {
  let made: { value: T } | undefined;
  return () => {
    made ??= { value: make() };
    return made.value;
  };
}

/** The response text exactly as upstream sent it. */
export const catalogText = once(() => gunzipSync(readFileSync(FIXTURE)).toString('utf8'));

/** The decoded response. Shared, so copy it before changing anything. */
export const catalogBody = once((): CatalogBody => JSON.parse(catalogText()));

// Built on import, so that the first test of a file does not pay for it out of its own time limit.
const index = buildSnapshotIndex(parseCatalog(catalogBody()));

/** The catalog as the server indexes it. */
export function catalogIndex(): SnapshotIndex {
  return index;
}

/** A product of the indexed catalog. Throws on a name the fixture does not have. */
export function productNamed(name: string): Product {
  const product = catalogIndex().byName.get(name);
  if (!product) throw new Error(`The fixture has no product named ${name}.`);
  return product;
}

/** The names of products or cycles, in order. */
export function namesOf(items: Iterable<{ readonly name: string }>): string[] {
  return [...items].map(({ name }) => name);
}
