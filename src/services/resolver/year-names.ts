/**
 * @fileoverview Names of Microsoft products that depend on the year beside them: `SQL 2019`,
 * `Server 2022`, and `Windows 2016`, which is a release of Windows Server. A year is also a date or
 * part of a copyright line, so the whole text has to be about that release.
 * @module services/resolver/year-names
 */

import type { Cycle, Product, SnapshotIndex } from '@/services/snapshot/snapshot-types.js';
import { BRANCH_COMPONENTS, newestPatch } from './build-number.js';
import {
  contract,
  isDottedNumber,
  joinText,
  looksLikeVersion,
  numericParts,
  startsWithNumbers,
  words,
} from './normalize.js';
import { SERVER_RELEASES, YEAR_EDITIONS, YEAR_NAMES } from './resolver-tables.js';

/** Longest full name looked for at the start of a text, as in `Microsoft Windows NT Server`. */
const MAX_NAME_WORDS = 4;

const ARCHITECTURE = /\b(?:x(?:86[-_]64|64|86)|amd64|ia64|(?:32|64)[- ]?bit)\b/g;

const PATCH_LEVEL = /^(?:r2|sp\d[a-z]?|rtm|gdr|qfe|(?:cu|kb)\d+(?:\+(?:gdr|qfe))?)$/;

/** Words that can stand beside a year without changing what it is a year of. */
const NEUTRAL_WORDS: ReadonlySet<string> = new Set([
  ...['build', 'edition', 'is', 'os', 'rel', 'release', 'v', 'ver', 'version', 'vm'],
]);

/**
 * The product `SQL` or `Server` means when the text is about a release of the year it gives. On its
 * own, or beside another number, the word could be anyone's.
 */
export function findByYear(index: SnapshotIndex, name: string, rest: string): Product | undefined {
  const product = productOfYearName(index, name);
  return product && namesRelease(product, joinText(name, rest)) ? product : undefined;
}

/** The product to suggest for `SQL` or `Server` when a year of it stands anywhere in the text. */
export function suggestByYear(
  index: SnapshotIndex,
  name: string,
  rest: string,
): Product | undefined {
  const product = productOfYearName(index, name);
  const years = rest.match(/(?<!\d)20\d\d(?!\d)/g) ?? [];
  return years.some((year) => product && cyclesOfYear(product, year).length > 0)
    ? product
    : undefined;
}

/** Whether a word is one of those names joined to a year: `SQL2019`. */
export function isYearName(name: string, year: string): boolean {
  return YEAR_NAMES.has(name.toLowerCase()) && /^20\d\d(?!\d)/.test(year);
}

/** Windows Server in place of Windows, when the text beside the name gives a release of it. */
export function orServer(index: SnapshotIndex, product: Product, rest: string): Product {
  const server = product.name === 'windows' ? index.byName.get('windows-server') : undefined;
  return server && namesRelease(server, joinText('windows', rest)) ? server : product;
}

function productOfYearName(index: SnapshotIndex, name: string): Product | undefined {
  return index.byName.get(YEAR_NAMES.get(name.toLowerCase()) ?? '');
}

/**
 * Whether the text names a release of the product by its year. The year is the first version in it,
 * and every other word belongs to that release. A text that begins with the product's full name, as
 * `Windows` with `Server 2019` does, needs no more than the year.
 */
function namesRelease(product: Product, text: string): boolean {
  const spoken = words(contract(text).replace(ARCHITECTURE, ' '));
  const year = spoken.find(looksLikeVersion) ?? '';
  const cycles = cyclesOfYear(product, year);
  if (cycles.length === 0) return false;
  if (beginsWithFullName(product, spoken)) return true;

  const isEdition = (word: string) => {
    const [first, last] = YEAR_EDITIONS.get(product.name)?.get(word) ?? [];
    return first !== undefined && last !== undefined && first <= +year && +year <= last;
  };
  const saysServer = spoken.includes('server');
  // Windows 2000 was the name of both.
  if (year === '2000' && product.name === 'windows-server') {
    if (!saysServer && !spoken.some(isEdition)) return false;
  }
  return spoken.every(
    (word) =>
      word === year ||
      product.terms.nameWords.has(word) ||
      NEUTRAL_WORDS.has(word) ||
      PATCH_LEVEL.test(word) ||
      isEdition(word) ||
      // `Windows 2019 LTSC` is the long-term release of Windows 10.
      (word === 'ltsc' && saysServer) ||
      isNumberOf(product, cycles, year, word),
  );
}

function beginsWithFullName({ terms }: Product, spoken: readonly string[]): boolean {
  for (let count = 2; count <= Math.min(MAX_NAME_WORDS, spoken.length); count++) {
    if (terms.names.includes(spoken.slice(0, count).join(''))) return true;
  }
  return false;
}

/** Whether a number is the release or a build that goes with the year: `1809`, `17763.5329`. */
function isNumberOf(
  product: Product,
  cycles: readonly Cycle[],
  year: string,
  word: string,
): boolean {
  const isServer = product.name === 'windows-server';
  if (isServer && SERVER_RELEASES.get(year) === word) return true;
  if (!isDottedNumber(word)) return false;
  const numbers = numericParts(word);
  return cycles.some((cycle) => {
    const newest = newestPatch(cycle);
    if (isServer && numbers[0] === newest[2]) return true;
    // Every Windows since 10 calls itself 10.0, so there the build has to agree as well.
    const shared = isServer && newest[0] === 10 ? BRANCH_COMPONENTS + 1 : BRANCH_COMPONENTS;
    return startsWithNumbers(numbers, newest.slice(0, shared));
  });
}

/** The releases of a year: `15.0` for `2019`, its label. `2004-sac` is no year but version 2004. */
function cyclesOfYear({ cycles }: Product, year: string): readonly Cycle[] {
  if (!/^20\d\d$/.test(year)) return [];
  return cycles.filter(
    ({ label, name }) =>
      !/-s?ac$/.test(name) &&
      (words(label)[0] === year || words(name.replace(/-/g, ' '))[0] === year),
  );
}
