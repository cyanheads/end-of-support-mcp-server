/**
 * @fileoverview Reads which cycles a list is about: the whole catalog, the products and versions the
 * caller names, a category, or a tag.
 * @module services/lifecycle/support-scope
 */

import { cyclesOf } from '@/services/resolver/cycle-hit.js';
import { resolve } from '@/services/resolver/resolve.js';
import type { HostSystem, Resolution } from '@/services/resolver/resolver-types.js';
import { byName, inCategory, withTag } from '@/services/resolver/search-catalog.js';
import type { Cycle, Product, SnapshotIndex } from '@/services/snapshot/snapshot-types.js';
import { findRelated, isPackaged } from './related-records.js';

/** What the caller limits the list to. Every limit given has to hold. */
export interface ScopeRequest {
  readonly category?: string | undefined;
  /** Texts for the resolver, each a product with or without a version. Empty means no limit. */
  readonly products: readonly string[];
  readonly tag?: string | undefined;
}

/** A product a text means, with the cycles its version means there, or all of them without one. */
export interface Meaning {
  readonly cycles?: readonly Cycle[];
  readonly product: Product;
}

/** How one text was read. A name that several products share means each of them. */
export interface ScopeEntry {
  readonly input: string;
  readonly meanings: readonly Meaning[];
  /** Systems the text names beside the software: its host, its packager, or an image's base. */
  readonly systems: readonly HostSystem[];
}

/** A text that adds nothing. An ambiguous name is one when none of its products has the version. */
export interface UnresolvedEntry {
  readonly input: string;
  readonly resolution: Extract<
    Resolution,
    { outcome: 'ambiguous_product' | 'cycle_not_found' | 'product_not_found' }
  >;
}

/** The cycles a list covers. */
export interface SupportScope {
  /** Products by name, each with its cycles in upstream order. */
  readonly cycles: ReadonlyMap<Product, readonly Cycle[]>;
  readonly entries: readonly ScopeEntry[];
  /** Cycles named only as a distribution's package, which upstream's releases do not replace. */
  readonly packaged: ReadonlySet<Cycle>;
  readonly unresolved: readonly UnresolvedEntry[];
}

/** Reads the scope. A product named once with a version and once without counts whole. */
export function readScope(
  index: SnapshotIndex,
  { category, products: inputs, tag }: ScopeRequest,
): SupportScope {
  const entries: ScopeEntry[] = [];
  const unresolved: UnresolvedEntry[] = [];
  const named = new Map<Product, Set<Cycle>>();
  const packaged = new Set<Cycle>();
  const upstream = new Set<Cycle>();
  const add = (input: string, resolution: Resolution, meanings: readonly Meaning[]) => {
    const related = findRelated(index, resolution, input);
    const builds = isPackaged(related) ? packaged : upstream;
    for (const { cycles, product } of meanings) {
      const listed = named.get(product) ?? new Set();
      for (const cycle of cycles ?? product.cycles) {
        listed.add(cycle);
        builds.add(cycle);
      }
      named.set(product, listed);
    }
    const systems = related.filter(({ relation }) => relation !== 'runs_os');
    entries.push({ input, meanings, systems });
  };

  for (const input of inputs) {
    const resolution = resolve(index, input);
    switch (resolution.outcome) {
      case 'matched':
        add(input, resolution, [{ product: resolution.product, cycles: [resolution.cycle] }]);
        break;
      case 'ambiguous_cycle':
        add(input, resolution, [{ product: resolution.product, cycles: resolution.cycles }]);
        break;
      case 'version_needed':
        add(input, resolution, [{ product: resolution.product }]);
        break;
      case 'ambiguous_product': {
        const meanings = readCandidates(resolution);
        if (meanings.length > 0) add(input, resolution, meanings);
        else unresolved.push({ input, resolution });
        break;
      }
      case 'cycle_not_found':
      case 'product_not_found':
        unresolved.push({ input, resolution });
        break;
      default:
        resolution satisfies never;
    }
  }

  const limits = [
    ...(category === undefined ? [] : [inCategory(index, category)]),
    ...(tag === undefined ? [] : [withTag(index, tag)]),
  ];
  const covered = (inputs.length > 0 ? [...named.keys()] : index.products)
    .filter((product) => limits.every((products) => products.has(product)))
    .toSorted(byName);
  const cyclesInScope = (product: Product) => {
    const listed = named.get(product);
    return listed ? product.cycles.filter((cycle) => listed.has(cycle)) : product.cycles;
  };
  return {
    cycles: new Map(covered.map((product) => [product, cyclesInScope(product)])),
    entries,
    packaged: packaged.difference(upstream),
    unresolved,
  };
}

/** The products that have the version, or every product when the text gives none. */
function readCandidates({
  candidates,
}: Extract<Resolution, { outcome: 'ambiguous_product' }>): Meaning[] {
  return candidates.flatMap(({ hit, product }) => {
    if (hit.kind === 'version_needed') return [{ product }];
    return hit.kind === 'none' ? [] : [{ product, cycles: cyclesOf(hit) }];
  });
}
