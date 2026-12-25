/**
 * @fileoverview Reads which cycles a list is about: the whole catalog, the products and versions the
 * caller names, a category, or a tag.
 * @module services/lifecycle/support-scope
 */

import { cyclesOf } from '@/services/resolver/cycle-hit.js';
import { findOthers } from '@/services/resolver/find-others.js';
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
  /** Parts of the text that it was not read as: `Redis 6`. */
  readonly others: readonly string[];
  /** Systems the text names beside the software: its host, its packager, or an image's base. */
  readonly systems: readonly HostSystem[];
}

/** A text that adds nothing. An ambiguous name is one when none of its products has the version. */
export interface UnresolvedEntry {
  readonly input: string;
  /** As in {@link ScopeEntry}, since the entries behind an unknown one can be known. */
  readonly others: readonly string[];
  readonly resolution: Extract<
    Resolution,
    { outcome: 'ambiguous_product' | 'cycle_not_found' | 'product_not_found' }
  >;
}

/** A resolved product dropped by a `category` or `tag` filter. */
export interface ExcludedProduct {
  readonly byCategory: boolean;
  readonly byTag: boolean;
  readonly product: Product;
}

/** The cycles a list covers. */
export interface SupportScope {
  /** Products by name, each with its cycles in upstream order. */
  readonly cycles: ReadonlyMap<Product, readonly Cycle[]>;
  readonly entries: readonly ScopeEntry[];
  /** Resolved products dropped by `category` or `tag`, in name order, each once. */
  readonly excluded: readonly ExcludedProduct[];
  /** Cycles named only as a distribution's package, which upstream's releases do not replace. */
  readonly packaged: ReadonlySet<Cycle>;
  readonly unresolved: readonly UnresolvedEntry[];
}

/** One text as it was read, before it is added to a scope. */
export type EntryReading =
  | { readonly kind: 'entry'; readonly entry: ScopeEntry; readonly isPackaged: boolean }
  | { readonly kind: 'unresolved'; readonly entry: UnresolvedEntry };

/** Reads one of the texts a scope is limited to. The answer depends on nothing but the text. */
export function readEntry(index: SnapshotIndex, input: string): EntryReading {
  const resolution = resolve(index, input);
  const others = findOthers(index, input, resolution);
  const toEntry = (meanings: readonly Meaning[]): EntryReading => {
    const related = findRelated(index, resolution, input);
    const systems = related.filter(({ relation }) => relation !== 'runs_os');
    return {
      kind: 'entry',
      entry: { input, meanings, others, systems },
      isPackaged: isPackaged(related),
    };
  };

  switch (resolution.outcome) {
    case 'matched':
      return toEntry([{ product: resolution.product, cycles: [resolution.cycle] }]);
    case 'ambiguous_cycle':
      return toEntry([{ product: resolution.product, cycles: resolution.cycles }]);
    case 'version_needed':
      return toEntry([{ product: resolution.product }]);
    case 'ambiguous_product': {
      const meanings = readCandidates(resolution);
      return meanings.length > 0
        ? toEntry(meanings)
        : { kind: 'unresolved', entry: { input, others, resolution } };
    }
    case 'cycle_not_found':
    case 'product_not_found':
      return { kind: 'unresolved', entry: { input, others, resolution } };
    default:
      return resolution satisfies never;
  }
}

/**
 * Puts the scope together from the readings of `products`, one for each text in the order sent. A
 * product named once with a version and once without counts whole.
 */
export function readScope(
  index: SnapshotIndex,
  { category, products: inputs, tag }: ScopeRequest,
  readings: readonly EntryReading[],
): SupportScope {
  const entries: ScopeEntry[] = [];
  const unresolved: UnresolvedEntry[] = [];
  const named = new Map<Product, Set<Cycle>>();
  const packaged = new Set<Cycle>();
  const upstream = new Set<Cycle>();
  for (const reading of readings) {
    if (reading.kind === 'unresolved') {
      unresolved.push(reading.entry);
      continue;
    }
    entries.push(reading.entry);
    const builds = reading.isPackaged ? packaged : upstream;
    for (const { cycles, product } of reading.entry.meanings) {
      const listed = named.get(product) ?? new Set();
      for (const cycle of cycles ?? product.cycles) {
        listed.add(cycle);
        builds.add(cycle);
      }
      named.set(product, listed);
    }
  }

  const categoryMatches = category === undefined ? undefined : inCategory(index, category);
  const tagMatches = tag === undefined ? undefined : withTag(index, tag);
  const limits = [
    ...(categoryMatches ? [categoryMatches] : []),
    ...(tagMatches ? [tagMatches] : []),
  ];
  const resolvedProducts = [...named.keys()].toSorted(byName);
  const covered = (inputs.length > 0 ? resolvedProducts : index.products)
    .filter((product) => limits.every((products) => products.has(product)))
    .toSorted(byName);
  const excluded: ExcludedProduct[] =
    inputs.length === 0 || limits.length === 0
      ? []
      : resolvedProducts.flatMap((product) => {
          const byCategory = categoryMatches !== undefined && !categoryMatches.has(product);
          const byTag = tagMatches !== undefined && !tagMatches.has(product);
          return byCategory || byTag ? [{ product, byCategory, byTag }] : [];
        });
  const cyclesInScope = (product: Product) => {
    const listed = named.get(product);
    return listed ? product.cycles.filter((cycle) => listed.has(cycle)) : product.cycles;
  };
  return {
    cycles: new Map(covered.map((product) => [product, cyclesInScope(product)])),
    entries,
    excluded,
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
