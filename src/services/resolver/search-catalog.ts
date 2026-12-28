/**
 * @fileoverview Finds products by words, category, tag, or identifier, and says which filter is to
 * blame when nothing is left.
 * @module services/resolver/search-catalog
 */

import type { Cycle, Product, SnapshotIndex } from '@/services/snapshot/snapshot-types.js';
import {
  beginsName,
  findCovering,
  findHolding,
  listReadings,
  type TextReading,
} from './filter-cycles.js';
import { aliasOwners } from './find-model.js';
import { findProduct } from './find-product.js';
import { isIdentifier, isPurl } from './identifiers.js';
import { compact } from './normalize.js';

/** What a search can ask for. Filters combine with AND. */
export type SearchFilter = 'category' | 'identifier' | 'tag' | 'text';
export type SearchFilters = Readonly<Partial<Record<SearchFilter, string | undefined>>>;

/** A product that passed every filter. */
export interface ProductMatch {
  /** The cycles that hold the words the product's own names lack. Absent when none were needed. */
  readonly cycles?: readonly Cycle[];
  readonly product: Product;
}

/** The result of a search. */
export interface CatalogSearch {
  /** Exact names first, then products found by name, then by a cycle, each alphabetical. */
  readonly matches: readonly ProductMatch[];
  /** The filter to drop when each finds something and no product passes them all. */
  readonly toDrop?: SearchFilter;
  /** Filters that find nothing even alone. */
  readonly unmatched: readonly SearchFilter[];
}

/** How well a product fits the text, best first. */
const RANKS = { exact: 0, name: 1, cycle: 2 } as const;

interface TextMatch extends ProductMatch {
  readonly rank: number;
}

/** Searches the catalog. Without filters it lists every product. */
export function searchCatalog(index: SnapshotIndex, filters: SearchFilters): CatalogSearch {
  const { category, identifier, tag, text } = filters;
  const found = text === undefined ? undefined : matchText(index, text);
  const passing = new Map<SearchFilter, ReadonlySet<Product>>();
  if (found) passing.set('text', new Set(found.map(({ product }) => product)));
  if (category !== undefined) passing.set('category', inCategory(index, category));
  if (tag !== undefined) passing.set('tag', withTag(index, tag));
  if (identifier !== undefined) passing.set('identifier', withIdentifier(index, identifier));

  const candidates: readonly TextMatch[] =
    found ?? index.products.map((product) => ({ product, rank: RANKS.exact }));
  const matches = candidates
    .filter(({ product }) => [...passing.values()].every((products) => products.has(product)))
    .toSorted((a, b) => a.rank - b.rank || byName(a.product, b.product));

  const unmatched = [...passing].filter(([, { size }]) => size === 0).map(([filter]) => filter);
  const toDrop =
    matches.length === 0 && unmatched.length === 0 ? findFilterToDrop(index, passing) : undefined;
  return { matches, unmatched, ...(toDrop && { toDrop }) };
}

/** The products of a category, in any casing. */
export function inCategory({ products }: SnapshotIndex, category: string): Set<Product> {
  const wanted = compact(category);
  return new Set(products.filter((product) => compact(product.category) === wanted));
}

/** The products with a tag, in any casing, with a space or a hyphen between its words. */
export function withTag({ products }: SnapshotIndex, tag: string): Set<Product> {
  const wanted = compact(tag);
  return new Set(products.filter(({ tags }) => tags.some((own) => compact(own) === wanted)));
}

/** Orders products by name, the same way on every machine. */
export function byName(a: Product, b: Product): number {
  return a.name < b.name ? -1 : a.name > b.name ? 1 : 0;
}

/** The products a CPE or package URL names, whatever version it carries. */
function withIdentifier(index: SnapshotIndex, identifier: string): Set<Product> {
  const text = identifier.trim();
  if (!isIdentifier(text)) return new Set();
  const found = findProduct(index, withoutVersion(text), '');
  if (found.kind === 'none') return new Set();
  return new Set(found.kind === 'product' ? [found.product] : found.products);
}

/**
 * Cuts the version out of an identifier, since products that share one are told apart by it. A CPE
 * keeps its part, vendor, and product, and a package URL its qualifiers, which can name a registry.
 */
function withoutVersion(identifier: string): string {
  if (isPurl(identifier)) return identifier.replace(/@[^@/?#]*(?=[?#]|$)/, '');
  const kept = /^cpe:2\.3:/i.test(identifier) ? 5 : 4;
  return identifier
    .split(/(?<!\\):/)
    .slice(0, kept)
    .join(':');
}

/** Matches products by the first reading of a text that finds any. */
function matchText(index: SnapshotIndex, text: string): TextMatch[] {
  const key = compact(text);
  const exact = new Set(index.names.get(key));
  for (const reading of listReadings(index, text)) {
    const found = matchReading(index, exact, reading);
    if (found.length > 0) return found;
  }
  const models = index.byTag.get('llm');
  if (!models) return [];
  const keys = [key];
  return models.flatMap((product) => {
    const cycles = aliasOwners(product, keys);
    return cycles.length > 0 ? [{ product, cycles, rank: RANKS.cycle }] : [];
  });
}

/**
 * Matches products by words. A text whose words all begin a word of the product's names, or are one
 * of its names (`jdk`), finds it by name. Otherwise the words that are no name have to be in one cycle.
 */
function matchReading(
  { products }: SnapshotIndex,
  exact: ReadonlySet<Product>,
  reading: TextReading,
): TextMatch[] {
  const { isName, words } = reading;
  return products.flatMap((product): TextMatch[] => {
    if (exact.has(product)) return [{ product, rank: RANKS.exact }];
    if (words.every((word) => isName(product, word) || beginsName(product, word))) {
      return [{ product, rank: RANKS.name }];
    }
    const holding = findHolding(product, reading);
    // A patch number alone would fit a release of nearly every product.
    const cycles =
      holding.length > 0 || !words.some((word) => isName(product, word))
        ? holding
        : findCovering(product, reading);
    return cycles.length > 0 ? [{ product, cycles, rank: RANKS.cycle }] : [];
  });
}

/** The filter with the fewest products of its own, among those whose removal leaves a result. */
function findFilterToDrop(
  { products }: SnapshotIndex,
  passing: ReadonlyMap<SearchFilter, ReadonlySet<Product>>,
): SearchFilter | undefined {
  const [narrowest] = [...passing]
    .filter(([dropped]) =>
      products.some((product) =>
        [...passing].every(([filter, passed]) => filter === dropped || passed.has(product)),
      ),
    )
    .toSorted(([, a], [, b]) => a.size - b.size);
  return narrowest?.[0];
}
