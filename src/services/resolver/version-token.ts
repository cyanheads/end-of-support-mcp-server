/**
 * @fileoverview Finds the version number in a short version, a build string, or pasted command
 * output, and reads it on the scale the product's cycles are named on.
 * @module services/resolver/version-token
 */

import type { Cycle, Product } from '@/services/snapshot/snapshot-types.js';
import { newestPatch } from './build-number.js';
import { compact, contract, numericParts, startsWithNumbers } from './normalize.js';
import { BRANCH_NUMBERED, CYCLE_PREFIXES, JAVA_TAG } from './resolver-tables.js';
import type { VersionToken } from './resolver-types.js';

/** A token with the place it was found, so the words before it can be checked. */
export interface LocatedToken extends VersionToken {
  readonly start: number;
}

/** Result of scanning `npm list`, `yarn list`, or a standalone `<pkg>@<version>` token. */
export type NpmPackageScan =
  | { readonly kind: 'tree'; readonly versions: readonly string[] }
  | {
      readonly kind: 'standalone';
      readonly matched: boolean;
      readonly pkg: string;
      readonly version: string;
    };

/** Tree connectors printed by `npm list` and `yarn list` (Unicode and ASCII). */
const NPM_TREE_CONNECTOR = /(?:^|[\s│|])(?:[└├]─+┬?|[`+]--)(?=\s)/;
/** Header line of `yarn list` output. */
const YARN_LIST_HEADER = /^yarn list v\d/i;
/** Project header line printed by `npm list` (e.g. `shop@4.0.0 /srv/shop`). */
const NPM_LIST_HEADER = /^(?:@[a-z0-9._-]+\/)?[a-z0-9._-]+@v?\d\S*(?:\s|$)/i;
const NPM_TREE_ENTRY =
  /(?:^|[\s│|])(?:[└├]─+┬?|[`+]--)\s+(?<pkg>(?:@[a-z0-9._-]+\/)?[a-z0-9._-]+)@(?<ver>v?\d\S*)/gi;
const STANDALONE_NPM_SPEC = /^(?<pkg>(?:@[a-z0-9._-]+\/)?[a-z0-9._-]+)@(?<ver>v?\d\S*)$/i;
const HOMEBREW_VERSION = /^\d+(?:\.\d+)?$/;
const NPM_LIST_FLAGS: ReadonlySet<string> = new Set(['deduped', 'extraneous', 'overridden']);

/** Whether a version text is the tree printed by `npm list` or `yarn list`. */
export function isNpmTree(text: string): boolean {
  const trimmed = text.trim();
  if (YARN_LIST_HEADER.test(trimmed) || NPM_TREE_CONNECTOR.test(trimmed)) return true;
  return NPM_LIST_HEADER.test(trimmed) && /\s\(empty\)$/.test(trimmed);
}

/**
 * Scans `npm list` / `yarn list` output or a standalone `<pkg>@<version>` token against
 * `product.terms.npmPackages`. Returns undefined for unrelated version formats (including Homebrew
 * `<formula>@<slot> <installed>` lines).
 */
export function scanNpmPackages(product: Product, text: string): NpmPackageScan | undefined {
  const trimmed = text.trim();
  if (trimmed === '') return;
  if (isNpmTree(trimmed)) {
    const own = new Set(product.terms.npmPackages);
    const versions = new Set<string>();
    if (own.size > 0) {
      for (const match of trimmed.matchAll(NPM_TREE_ENTRY)) {
        const pkg = match.groups?.pkg?.toLowerCase();
        const ver = match.groups?.ver;
        if (pkg && ver && own.has(pkg)) versions.add(ver);
      }
    }
    return { kind: 'tree', versions: [...versions] };
  }
  if (!trimmed.includes('@')) return;
  const [first = '', ...rest] = trimmed.split(/\s+/);
  const spec = STANDALONE_NPM_SPEC.exec(first)?.groups;
  if (!spec?.pkg || !spec.ver) return;
  for (let i = 0; i < rest.length; i++) {
    const part = rest[i]?.toLowerCase() ?? '';
    if (NPM_LIST_FLAGS.has(part)) continue;
    if (part === '->' && i + 1 < rest.length) {
      i++;
      continue;
    }
    return;
  }
  const pkg = spec.pkg.toLowerCase();
  if (product.terms.npmPackages.length === 0 && !pkg.startsWith('@')) return;
  const isHomebrewSlot =
    rest.length === 0 &&
    !pkg.startsWith('@') &&
    HOMEBREW_VERSION.test(spec.ver) &&
    product.terms.names.includes(compact(pkg));
  return {
    kind: 'standalone',
    pkg,
    version: spec.ver,
    matched: product.terms.npmPackages.includes(pkg) || isHomebrewSlot,
  };
}

interface NamePatterns {
  /** `go1.21.5`, `nginx/1.24.0`, `Erlang/OTP 26`, `"node": "18.16.0"`. */
  readonly afterName: RegExp;
  /** `10.6.16-MariaDB`. */
  readonly beforeName: RegExp;
  /** `version 17`, `PHP 8`. */
  readonly labeled: RegExp;
}

const NUMBER = String.raw`(?<number>\d+(?:\.\d+)*)`;
const DOTTED = String.raw`(?<number>\d+(?:\.\d+)+)`;
const SUFFIX = String.raw`(?<suffix>[a-z]\w*)?`;

const LEADING_WHOLE = new RegExp(String.raw`^ *v?(?<number>\d+)${SUFFIX}(?![\w.])`);
const FIRST_DOTTED = new RegExp(String.raw`(?<![\w.])v?${DOTTED}${SUFFIX}`);
const FIRST_WHOLE = new RegExp(String.raw`(?<![\w.])(?<number>\d+)${SUFFIX}`);
const AFTER_DISTRIB = new RegExp(String.raw`\bdistrib ${DOTTED}`);
/** `net8.0`, `netcoreapp3.1`. A patch level is no version: `cu17` is not SQL Server 17. */
const JOINED_TO_WORD = new RegExp(
  String.raw`^(?!(?:(?:cu|r|sp|tl|u)\d\d?|kb\d+)(?![\d.]))[a-z]+${NUMBER}`,
);

/** Java 1.5 was the first that was also called by its second number. */
const FIRST_RENUMBERED_JAVA = 5;

/** Compiled once per product. The key keeps an entry only as long as its catalog copy is in use. */
const compiledPatterns = new WeakMap<Product, NamePatterns>();

/**
 * Returns the version numbers the text may mean, best first. There are two only when a whole number
 * leads and a dotted one follows: `2022 17.8.3` is one version said twice, `26 [erts-14.2.1]` is not,
 * and only the product's cycles can tell which. `text` must be folded, with single spaces.
 */
export function readVersionTokens(product: Product, text: string): LocatedToken[] {
  if (!/\d/.test(text)) return [];
  const npm = scanNpmPackages(product, text);
  if (npm) {
    if (npm.kind === 'tree') {
      return npm.versions.length === 1 && npm.versions[0]
        ? readVersionTokens(product, npm.versions[0])
        : [];
    }
    return npm.matched ? readVersionTokens(product, npm.version) : [];
  }
  const plain = blankOut(product, text);
  const read = (pattern: RegExp) => toToken(product, plain, pattern.exec(plain));

  const { afterName, beforeName, labeled } = patternsFor(product);
  const named = read(afterName) ?? read(beforeName) ?? read(AFTER_DISTRIB);
  const dotted = read(FIRST_DOTTED);
  const leading = named ?? read(LEADING_WHOLE);
  if (leading) {
    return dotted && !leading.text.includes('.') ? [leading, dotted] : [leading];
  }
  const token = dotted ?? read(labeled) ?? read(FIRST_WHOLE) ?? read(JOINED_TO_WORD);
  return token ? [token] : [];
}

/**
 * The installed version, for a cycle that is already known: the longest number on the scale the
 * cycle is named on, from the one that decided and those in the texts. `2019` is the name of SQL
 * Server 15.0 and not a version of it. Device and AI models have none.
 */
export function readInstalled(
  product: Product,
  cycle: Cycle,
  texts: readonly string[],
  decided: VersionToken | undefined,
): VersionToken | undefined {
  if (product.hasModels) return;
  const read = texts.flatMap((text) => readVersionTokens(product, contract(text)));
  const [installed] = [...(decided ? [decided] : []), ...read]
    .filter(({ numbers }) => isOnScale(product, cycle, numbers))
    .toSorted((a, b) => b.numbers.length - a.numbers.length);
  return (
    installed && { numbers: installed.numbers, suffix: installed.suffix, text: installed.text }
  );
}

/** Whether a number counts as the cycle's name does, or as its newest patch does. */
function isOnScale({ name }: Product, cycle: Cycle, numbers: readonly number[]): boolean {
  const { numbers: named } = cycle.keys;
  if (!named || startsWithNumbers(numbers, named) || startsWithNumbers(named, numbers)) return true;
  const [major = 0] = numbers;
  const [newest = 0] = newestPatch(cycle);
  // Drivers of R580 count from 580 to 582.
  return (
    major === newest || (BRANCH_NUMBERED.has(name) && major > (named[0] ?? 0) && major < newest)
  );
}

/**
 * Blanks out numbers and letters that are not part of the version: a package epoch (`5:24.0.7`), the
 * bitness of a build, and the prefix of the product's cycle names. Positions stay as they were.
 */
function blankOut(product: Product, text: string): string {
  const blank = (part: string) => ' '.repeat(part.length);
  const prefix = CYCLE_PREFIXES.get(product.name);
  const plain = text.replace(/^\d+:(?=\d)/, blank).replace(/\b(?:32|64)[- ]?bit\b/g, blank);
  return prefix
    ? plain.replace(/(?<![\w.])[a-z]+[-.]?(?=\d)/g, (part) =>
        part === prefix ? blank(part) : part,
      )
    : plain;
}

function toToken(
  product: Product,
  text: string,
  match: RegExpExecArray | null,
): LocatedToken | undefined {
  const number = match?.groups?.number;
  if (!match || !number) return;
  const start = match.index + match[0].indexOf(number);
  return {
    text: number,
    numbers: readOnProductScale(product, text, numericParts(number)),
    suffix: match.groups?.suffix ?? '',
    start,
  };
}

/** Some products report a version on a different scale than the one their cycles are named on. */
function readOnProductScale(
  product: Product,
  text: string,
  numbers: readonly number[],
): readonly number[] {
  // Java has two names from 1.5, which is also 5, to 1.8. Up to 1.4 it has only the one.
  const [major, minor = 0] = numbers;
  if (product.tags.includes(JAVA_TAG) && major === 1 && minor >= FIRST_RENUMBERED_JAVA) {
    return numbers.slice(1);
  }
  // `oslevel -s` prints 7200-05-03 for 7.2 technology level 5.
  if (product.name === 'ibm-aix') {
    const level = /\b(?<major>\d)(?<minor>\d)00-(?<level>\d\d)/.exec(text)?.groups;
    if (level) return [level.major, level.minor, level.level].map(Number);
  }
  // Service packs are minor versions: 15 SP4 is cycle 15.4.
  if (product.name === 'sles') {
    const pack = /\b(?<major>\d{1,3})[ -]?sp(?<minor>\d)/.exec(text)?.groups;
    if (pack) return [pack.major, pack.minor].map(Number);
  }
  return numbers;
}

function patternsFor(product: Product): NamePatterns {
  const cached = compiledPatterns.get(product);
  if (cached) return cached;
  const names = product.terms.names.filter((name) => name.length > 1).map(looseName);
  const name = `(?:${names.join('|')})`;
  const patterns = {
    afterName: new RegExp(`(?<![a-z0-9-])${name}(?:[-/ ]|["' ]?: ?["']?)?v?${NUMBER}${SUFFIX}`),
    beforeName: new RegExp(String.raw`(?<![\w.])${DOTTED}-${name}\b`),
    labeled: new RegExp(
      String.raw`(?<![a-z0-9])(?:${name}|version|release|ver|v)[-/ =]*v?(?<number>\d+)${SUFFIX}`,
    ),
  };
  compiledPatterns.set(product, patterns);
  return patterns;
}

/** Lets one separator stand anywhere in a compact name, so `erlangotp` finds `Erlang/OTP`. */
function looseName(name: string): string {
  return [...name].map((char) => char.replace(/[^\p{L}\p{N}]/u, String.raw`\$&`)).join('[-_/ ]?');
}
