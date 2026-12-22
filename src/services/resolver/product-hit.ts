/**
 * @fileoverview Builds product hits, and narrows an identifier that several products share to the
 * products that know the version.
 * @module services/resolver/product-hit
 */

import type { Product, SnapshotIndex } from '@/services/snapshot/snapshot-types.js';
import { findsCycle } from './cycle-hit.js';
import { readCycles } from './read-cycle.js';
import type { InputForm, ProductHit } from './resolver-types.js';

/** How a product named in words was named. */
export const TEXT: InputForm = { kind: 'text' };

/** A miss names at most this many products. */
const MAX_CLOSEST = 3;

/** What is known besides the product. */
export interface HitDetails {
  /** Version text found beside the name. */
  readonly phrase: string;
  readonly source: InputForm;
  /** Version text sent separately. */
  readonly version: string;
}

/** No product, with the first few that the text may have meant. */
export function toMiss(closest: readonly Product[]): ProductHit {
  return { kind: 'none', closest: [...new Set(closest)].slice(0, MAX_CLOSEST) };
}

/** A hit on one product, on several, or on none. */
export function toProductHit(products: readonly Product[], details: HitDetails): ProductHit {
  const { phrase, source, version } = details;
  const [product, ...others] = products;
  if (!product) return { kind: 'none', closest: [] };
  return others.length === 0
    ? { kind: 'product', product, phrase, source, version }
    : { kind: 'products', products, phrase, version };
}

/**
 * Like {@link toProductHit}, for an identifier. Ansible and ansible-core share a CPE, and Varnish and
 * Vinyl Cache an image, but mostly only one of them has the version.
 */
export function toIdentifierHit(
  index: SnapshotIndex,
  products: readonly Product[],
  details: HitDetails,
): ProductHit {
  if (products.length < 2) return toProductHit(products, details);
  const knowing = readCycles(index, products, details.phrase, details.version)
    .filter(({ hit }) => findsCycle(hit))
    .map(({ product }) => product);
  return toProductHit(knowing.length > 0 ? knowing : products, details);
}
