/**
 * @fileoverview Finds the cycles of a product whose names hold given words, for the search and for
 * narrowing one product. Looser than the resolver on purpose: the caller sees every hit, so nothing
 * has to be explained or ruled out.
 * @module services/resolver/filter-cycles
 */

import type { Cycle, Product, SnapshotIndex } from '@/services/snapshot/snapshot-types.js';
import { aliasOwners } from './find-model.js';
import {
  compact,
  contract,
  isDottedNumber,
  numericParts,
  startsWithNumbers,
  words,
} from './normalize.js';
import { EDITION_WORDS } from './resolver-tables.js';
import { keepWindowsEdition } from './windows-cycles.js';

/** One way to read a text: where its words end, and which of them are said of the product. */
export interface TextReading {
  /** Whether a word is one of the product's own names, or in a partial reading how one begins. */
  readonly isName: (product: Product, word: string) => boolean;
  readonly isPartial: boolean;
  readonly words: readonly string[];
}

/** The words of a filter or search text, in the spelling cycle names are indexed under. */
export function searchWords(text: string): string[] {
  return words(contract(text));
}

/**
 * The readings of a text, best first: as written, with names split from the numbers written against
 * them (`rhel9`), and both again with words that only begin a name (`kube 1.30`). A later reading
 * counts only where the earlier ones find nothing. A text without a word has none.
 */
export function listReadings(index: SnapshotIndex, text: string): TextReading[] {
  const spoken = searchWords(text);
  if (spoken.length === 0) return [];
  const split = spoken.flatMap((word) => /^([a-z]{2,})(\d.*)$/.exec(word)?.slice(1) ?? [word]);
  const spellings = split.length > spoken.length ? [spoken, split] : [spoken];
  // A group name such as `jdk` is a name of each of its products.
  const named = new Map([...spoken, ...split].map((word) => [word, index.names.get(word)]));
  const isName = (product: Product, word: string) =>
    product.terms.nameWords.has(word) || named.get(word)?.includes(product) === true;
  return [
    ...spellings.map((spelling) => ({ words: spelling, isName, isPartial: false })),
    ...spellings.map((spelling) => ({ words: spelling, isName: beginsName, isPartial: true })),
  ];
}

/** Whether a word begins one of the words in the product's names. */
export function beginsName({ terms }: Product, word: string): boolean {
  return [...terms.nameWords].some((own) => own.startsWith(word));
}

/**
 * Narrows a product to the cycles that hold every word of a text, in upstream order. A word that
 * names the product and none of its cycles is no condition, so `Windows 11` narrows Windows as `11`
 * does. A text without a word finds nothing.
 */
export function filterCycles(
  index: SnapshotIndex,
  product: Product,
  text: string,
): readonly Cycle[] {
  for (const reading of listReadings(index, text)) {
    // The beginning of a name says nothing about cycles unless another word does.
    if (reading.isPartial && reading.words.every((word) => reading.isName(product, word))) continue;
    const holding = findHolding(product, reading);
    const cycles = holding.length > 0 ? holding : findCovering(product, reading);
    if (cycles.length > 0) return cycles;
  }
  return aliasOwners(product, [compact(text)]);
}

/**
 * The cycles that hold every word that does not name the product. A name that some cycles hold too is
 * a condition as long as one of them fits: Aurora has a release `3 (MySQL 8.0)`, and one called 8.4.
 */
export function findHolding(product: Product, { isName, words }: TextReading): readonly Cycle[] {
  const isOwn = (word: string) => isName(product, word);
  const { vocabulary } = product.terms;
  const holding = keepHolding(
    product.cycles,
    words,
    (word) => isOwn(word) && !vocabulary.has(word),
  );
  return holding.length > 0 ? holding : keepHolding(product.cycles, words, isOwn);
}

/**
 * The cycles a text means that writes more than their names do: the patch 22.04.3 for release 22.04,
 * or an edition of Windows, which its cycles only abbreviate.
 */
export function findCovering(product: Product, { isName, words }: TextReading): readonly Cycle[] {
  const edition =
    product.name === 'windows' ? keepWindowsEdition(product.cycles, words.join(' ')) : [];
  const editionWords = edition.length > 0 ? EDITION_WORDS.get(product.name) : undefined;
  return (editionWords ? edition : product.cycles).filter((cycle) =>
    holdsWords(
      cycle,
      words,
      (word) => isName(product, word) || editionWords?.has(word) === true || isPatchOf(cycle, word),
    ),
  );
}

/** Decides whether a word needs no cycle to hold it. */
type IsOwn = (word: string) => boolean;

function keepHolding(
  cycles: readonly Cycle[],
  spoken: readonly string[],
  isOwn: IsOwn,
): readonly Cycle[] {
  return cycles.filter((cycle) => holdsWords(cycle, spoken, isOwn));
}

/**
 * Whether a cycle's name, label, or codename holds every word as a whole word, alone or joined to its
 * neighbor: `fold 4` finds `Fold4`. A number also holds for the cycles under it: `3` finds 3.14.
 */
function holdsWords({ keys }: Cycle, spoken: readonly string[], isOwn: IsOwn): boolean {
  const holds = (word: string) =>
    keys.words.has(word) ||
    keys.nameTokens.includes(word) ||
    keys.labelTokens.includes(word) ||
    (keys.numbers !== null &&
      isDottedNumber(word) &&
      startsWithNumbers(keys.numbers, numericParts(word)));
  const holdsPair = (start: number) => {
    const [first, second] = [spoken[start], spoken[start + 1]];
    return first !== undefined && second !== undefined && holds(first + second);
  };
  return spoken.every((word, i) => isOwn(word) || holds(word) || holdsPair(i) || holdsPair(i - 1));
}

/** Whether a number is a patch of the release a cycle is named after. */
function isPatchOf({ keys }: Cycle, word: string): boolean {
  return (
    keys.numbers !== null &&
    isDottedNumber(word) &&
    startsWithNumbers(numericParts(word), keys.numbers)
  );
}
