/**
 * @fileoverview Finds another product that a version text names, so its number is never read as a
 * release of the product that was asked for: `iPhone` with `iOS 17`, `linux` with `Debian 12`.
 * @module services/resolver/other-product
 */

import type { Product, SnapshotIndex } from '@/services/snapshot/snapshot-types.js';
import { elsewhere } from './cycle-hit.js';
import { words } from './normalize.js';
import { EDITION_WORDS, QUALIFIERS } from './resolver-tables.js';
import type { CycleHit } from './resolver-types.js';
import type { SpelledText } from './spelled-text.js';

/** Longest product name looked for beside a version, in words. */
const MAX_NAME_WORDS = 5;

/** Turns a miss into one that names the other product, when the text begins with or names one. */
export function orOtherProduct(
  index: SnapshotIndex,
  product: Product,
  { words: spoken }: SpelledText,
  hit: CycleHit,
): CycleHit {
  if (hit.kind !== 'none' || hit.elsewhere) return hit;
  const number = spoken.findIndex((word) => /\d/.test(word));
  const other =
    findNamedProduct(index, product, spoken, 'start') ??
    findNamedProduct(index, product, spoken.slice(0, Math.max(number, 0)), 'end');
  return other ? elsewhere(other) : hit;
}

/**
 * The other product whose name stands at one end of the words. A name that is part of this product's
 * own, or of its cycles, is not another product: `PostgreSQL` in Amazon RDS for PostgreSQL.
 */
export function findNamedProduct(
  index: SnapshotIndex,
  product: Product,
  spoken: readonly string[],
  end: 'end' | 'start',
): Product | undefined {
  for (let count = Math.min(MAX_NAME_WORDS, spoken.length); count > 0; count--) {
    const name = end === 'start' ? spoken.slice(0, count) : spoken.slice(-count);
    const [other, ...rest] = index.names.get(name.join('')) ?? [];
    if (!other) continue;
    return rest.length > 0 || other === product || isOwnName(product, other, name)
      ? undefined
      : other;
  }
  return;
}

/**
 * The distribution in front of a number, with the words that belong to its name there: `CentOS Linux`,
 * `Debian GNU/Linux`, `Red Hat Enterprise Linux Server`.
 */
export function findDistribution(
  index: SnapshotIndex,
  product: Product,
  spoken: readonly string[],
): Product | undefined {
  let end = spoken.length;
  while (end > 0 && QUALIFIERS.has(spoken[end - 1] ?? '')) end--;
  const other = findNamedProduct(index, product, spoken.slice(0, end), 'end');
  return other?.category === 'os' ? other : undefined;
}

function isOwnName(product: Product, other: Product, name: readonly string[]): boolean {
  const { nameWords, vocabulary } = product.terms;
  // Some distributions have `linux` in an alias, but on its own it names the kernel.
  if (product.category === 'os' && other.name === 'linux') return false;
  // `Express` is an edition of SQL Server as well as a framework.
  const editions = EDITION_WORDS.get(product.name);
  const isOwn = (word: string) =>
    nameWords.has(word) || vocabulary.has(word) || editions?.has(word) === true;
  if (name.every(isOwn)) return true;
  return [other.name, other.label, ...other.aliases].some((spelling) =>
    words(spelling).every((word) => nameWords.has(word)),
  );
}
