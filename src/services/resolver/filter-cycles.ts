/**
 * @fileoverview Narrows a product's cycles to the ones whose names hold given words. Looser than the
 * resolver on purpose: the caller sees every hit, so nothing has to be explained or ruled out.
 * @module services/resolver/filter-cycles
 */

import type { Cycle, Product } from '@/services/snapshot/snapshot-types.js';
import { contract, numericParts, startsWithNumbers, words } from './normalize.js';

/** The words of a filter or search text, in the spelling cycle names are indexed under. */
export function searchWords(text: string): string[] {
  return words(contract(text));
}

/**
 * Finds the cycles that hold every word of a text, in upstream order. A word that names the product
 * and none of its cycles is no condition, so `Windows 11` narrows Windows as `11` does. A text
 * without a word finds nothing.
 */
export function filterCycles(product: Product, text: string): Cycle[] {
  const spoken = searchWords(text);
  if (spoken.length === 0) return [];
  const { nameWords, vocabulary } = product.terms;
  const wanted = spoken.filter((word) => vocabulary.has(word) || !nameWords.has(word));
  return product.cycles.filter((cycle) => holdsWords(cycle, wanted));
}

/**
 * Whether a cycle's name, label, or codename holds every word as a whole word, alone or joined to its
 * neighbor: `fold 4` finds `Fold4`. A number also holds for the cycles under it: `3` finds 3.14.
 */
export function holdsWords({ keys }: Cycle, wanted: readonly string[]): boolean {
  const holds = (word: string) =>
    keys.words.has(word) ||
    keys.nameTokens.includes(word) ||
    keys.labelTokens.includes(word) ||
    (keys.numbers !== null &&
      /^\d+(?:\.\d+)*$/.test(word) &&
      startsWithNumbers(keys.numbers, numericParts(word)));
  const holdsPair = (start: number) => {
    const [first, second] = [wanted[start], wanted[start + 1]];
    return first !== undefined && second !== undefined && holds(first + second);
  };
  return wanted.every((word, i) => holds(word) || holdsPair(i) || holdsPair(i - 1));
}
