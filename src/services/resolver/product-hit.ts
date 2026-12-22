/**
 * @fileoverview Builds product hits, and narrows an identifier that several products share to the
 * products that know the version.
 * @module services/resolver/product-hit
 */

import type { Product, SnapshotIndex } from '@/services/snapshot/snapshot-types.js';
import { findsCycle } from './cycle-hit.js';
import { readCycle } from './read-cycle.js';
import type { InputForm, ProductHit } from './resolver-types.js';

/** What is known besides the product. */
export interface HitDetails {
  /** Version text found beside the name. */
  readonly phrase: string;
  readonly source: InputForm;
  /** Version text sent separately. */
  readonly version: string;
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
  const knowing = products.filter((product) =>
    findsCycle(readCycle(index, product, details.phrase, details.version)),
  );
  return toProductHit(knowing.length > 0 ? knowing : products, details);
}
