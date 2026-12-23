/**
 * @fileoverview Finds what a text lists behind the product it was read as: `nginx 1.18, postgres 12`.
 * Only the first gets an answer, so the caller has to be told of the rest, whether the catalog knows
 * it or not. What only describes the first is left out as far as it can be told.
 * @module services/resolver/find-others
 */

import type { Cycle, Product, SnapshotIndex } from '@/services/snapshot/snapshot-types.js';
import { isSameRelease } from './build-number.js';
import { cyclesOf } from './cycle-hit.js';
import { isIdentifier, splitIdentifiers } from './identifiers.js';
import { isKnownText } from './known-words.js';
import { splitList } from './list-parts.js';
import { words } from './normalize.js';
import { isOsRelease } from './os-release.js';
import { resolve } from './resolve.js';
import { MODEL_NOISE, NETWORK_WORDS } from './resolver-tables.js';
import type { Resolution } from './resolver-types.js';

/** A version and nothing else: `22.04 LTS`, `v3.2`. */
const VERSION = /^v?\d+(?:\.(?:\d+|x))*[a-z]?(?: (?:lts|r2|sp\d))*$/i;

/** A version within a part. A date or a time is none. */
const DOTTED = /^(?:[a-z]+)?v?\d+(?:\.(?:\d+|x))*[a-z]?$/i;

/** A part that says more of the first product begins with one of these: `build afdd53b`. */
const DETAIL_START =
  /^(?:build|by|chip|client|cu|edition|for|from|gdr|kb|memory|on|os build|patch|processor|rel|release|released|rev|revision|rtm|running|serial|service pack|sp|storage|update|using|ver|version|with)(?![a-z])/i;

/** Words of a banner about how a program was built or may be used. */
const BANNER =
  /\b(?:arguments|built|compiled|configure[ds]?|disabled|enabled|licensed?|warranty)\b|\bruntime environment\b|\b(?:client|j9|openj9|server) vm\b/i;

/** A line with a name in front: `Redis: 6`, `Release: 22.04`. */
const LINE = /^(?<key>[^:]{1,40}): (?<value>.*)$/;

/** A value that begins with a number: `6.2`, `"^17.0.2"`. */
const NUMBER_FIRST = /^["'<>=~^! ]*v?\d/i;

/** A path or the hash of a commit: `/opt/maven`, `61f9fd88f79f`. */
const NO_NAME = /^(?:\/|[a-z]:\\|(?=[a-f]*\d)[\da-f]{7,40}$)/i;

/** `2022-09-02`, or `Sep 2 2022` as the banner of SQL Server has it. */
const DATE =
  /^(?:\d{1,4}[-/]\d{1,2}[-/]\d{2,4}|(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]* \d{1,2},? \d{4})(?!\d)/i;

/** The names of lines that describe one system: `Release: 22.04`, `API version: 1.43`. */
const DETAIL_KEYS: ReadonlySet<string> = new Set([
  'api',
  'arch',
  'architecture',
  'build',
  'built',
  'buildversion',
  'codename',
  'color',
  'colour',
  'commit',
  'compiler',
  'context',
  'date',
  'description',
  'distributor',
  'encoding',
  'experience',
  'experimental',
  'factory',
  'family',
  'features',
  'hostname',
  'id',
  'jvm',
  'kernel',
  'license',
  'locale',
  'manufacturer',
  'model',
  'name',
  'number',
  'os',
  'platform',
  'product',
  'productname',
  'productversion',
  'protocols',
  'release',
  'revision',
  'running',
  'serial',
  'sha',
  'status',
  'type',
  'vendor',
  'version',
]);

/** Words that add no product to a list. */
const FILLER: ReadonlySet<string> = new Set([
  'above',
  'all',
  'also',
  'any',
  'below',
  'both',
  'co',
  'corp',
  'corporation',
  'earlier',
  'else',
  'etc',
  'gmbh',
  'higher',
  'inc',
  'it',
  'later',
  'llc',
  'lower',
  'ltd',
  'more',
  'newer',
  'none',
  'nothing',
  'older',
  'only',
  'other',
  'others',
  'please',
  'some',
  'thanks',
  'that',
  'this',
  'too',
  'up',
]);

const MODEL_WORDS: ReadonlySet<string> = new Set([
  ...FILLER,
  ...MODEL_NOISE,
  ...NETWORK_WORDS,
  'cellular',
  'fi',
  'gps',
  'wi',
]);

/** A number that counts or measures something, and is no name as `7-Zip` is: `64-bit`, `128GB`. */
const MEASURE = /^\d+-?(?:bit|cores?|gb|hz|inch|kb|mb|mhz|ghz|mm|nd|rd|st|tb|th|w)$/i;

/** A line of a system about its kernel is no other product. */
const KERNEL = 'linux';

/** What a part of the text turned out to be an entry of, for the parts behind it. */
interface Entry {
  readonly covered: ReadonlySet<Cycle>;
  readonly products: readonly Product[];
}

/**
 * The parts of a list, as written, that `found` says nothing about. A version that stands alone gets
 * the name of the product it belongs to.
 */
export function findOthers(index: SnapshotIndex, text: string, found: Resolution): string[] {
  return listOthers(index, text, found, false);
}

/**
 * The same for the version text beside a product. Its first part is the version, unless that names a
 * release of another product: `nginx 1.18` beside `Ubuntu 22.04`.
 */
export function findOthersInVersion(
  index: SnapshotIndex,
  version: string,
  found: Resolution,
): string[] {
  return listOthers(index, version, found, true);
}

function listOthers(
  index: SnapshotIndex,
  text: string,
  found: Resolution,
  isVersion: boolean,
): string[] {
  const trimmed = text.trim();
  if (isIdentifier(trimmed)) return [...new Set(splitIdentifiers(trimmed).slice(1))];
  if (isOsRelease(trimmed)) return [];

  const answer = toEntry(found);
  const others: string[] = [];
  const resolutions = new Map<string, Resolution>();
  const read = (part: string) => {
    const resolution = resolutions.get(part) ?? resolve(index, part);
    resolutions.set(part, resolution);
    return resolution;
  };
  /** The entry the parts are details of, until the next one. */
  let about = answer;
  // A miss names the system that the lines describe: `Description: Ubuntu 22.04.3 LTS`.
  const known = new Set(found.outcome === 'product_not_found' ? found.closest : answer.products);
  const parts = splitList(text);
  const first = parts[0]?.text ?? '';
  // `Python version: 3.8` in front of `Django version: 3.2`, and not of a program's `Go version: 1.20`.
  const isTable = /\bversion$/i.test(LINE.exec(first)?.groups?.key ?? '');
  let before = '';
  if (!(isVersion && namesOther(read(first), answer, found))) {
    parts.shift();
    before = first;
  }
  for (const { link, text: written } of parts) {
    const front = before;
    before = written;
    const last = others.at(-1);

    if (last !== undefined && VERSION.test(written)) {
      others[others.length - 1] = `${last}${/\d/.test(last) ? ', ' : ' '}${written}`;
      continue;
    }
    // What a program is built with is part of it: `built with OpenSSL 1.1.1f`. So is what is neither a
    // product nor has a version: `Office with activation key`.
    if (link?.toLowerCase() === 'with') {
      const isNamed = read(written).outcome !== 'product_not_found';
      if (BANNER.test(front) || !(isNamed || hasVersion(written))) continue;
    }
    // `Backup & Replication 12` is one name, and `lodash 4.17 and express 4.18` are two.
    if (link && !/\d/.test(front) && read(written).outcome === 'product_not_found') {
      if (last !== undefined) others[others.length - 1] = `${last} ${link} ${written}`;
      continue;
    }
    const line = readLine(written, isTable, known, read);
    if (!line || isAside(line.value, trimmed)) continue;
    const { quoted, value } = line;
    const other = read(value);
    const isUnknown = other.outcome === 'product_not_found';
    if (isDetail(value, about.products)) {
      const isOwn = toEntry(other).products.some((product) => about.products.includes(product));
      const named = isOwn && /\d/.test(value) ? value : nameOtherRelease(index, value, about);
      if (named === undefined || (isOwn && isCovered(other, about, found))) continue;
      others.push(isOwn ? quoted : named);
      continue;
    }
    if (isUnknown ? /^\d/.test(value) && !isNumberedName(value) : isCovered(other, answer, found)) {
      continue;
    }
    others.push(quoted);
    about = toEntry(other);
  }
  return [...new Set(others)];
}

/** What a part says, and the words of it to report. */
interface Line {
  /** Text that gets an answer when it is sent alone, if any of the part does. */
  readonly quoted: string;
  readonly value: string;
}

/**
 * Reads a part that can have the name of its line in front. The name is the product when only a number
 * follows it: `Redis: 6`. Undefined for a line about the system itself or about a product already
 * `known`, an option of a command, and an address.
 */
function readLine(
  part: string,
  isTable: boolean,
  known: ReadonlySet<Product>,
  read: (text: string) => Resolution,
): Line | undefined {
  if (BANNER.test(part) || /^(?:-|[A-Z][A-Z\d_]*=|[a-z]+:\/\/)/.test(part)) return;
  // The name of a line with nothing behind it.
  if (/^[^:]{1,40}:$/.test(part)) return;
  const { key, value = '' } = LINE.exec(part)?.groups ?? {};
  if (key === undefined) return { quoted: part, value: part };
  if (NO_NAME.test(value)) return;

  const names = words(key.replace(/[-_]/g, ' '));
  const isDetail = names.some((word) => DETAIL_KEYS.has(word));
  if (names.includes('version') && !(isTable && NUMBER_FIRST.test(value))) return;
  const isProduct = (text: string) => read(text).outcome !== 'product_not_found';
  if (NUMBER_FIRST.test(value)) {
    if (DATE.test(value) || MEASURE.test(value.split(' ', 2).join(''))) return;
    const isNamed = !isDetail || isProduct(key.replace(/\bversion$/i, ''));
    return isNamed ? { quoted: part, value: part } : undefined;
  }
  if (isDetail) {
    // `OS: Ubuntu 20.04` names another product, and `OS: Linux 5.15.0-67-generic` the kernel.
    const other = read(value);
    const isKnown = 'product' in other && !known.has(other.product) && namesRelease(other);
    return isKnown && other.product.name !== KERNEL ? { quoted: value, value } : undefined;
  }
  return { quoted: isProduct(value) ? value : part, value };
}

/** Whether a text is a name with a version behind it: `PgBouncer 1.17`. */
function hasVersion(text: string): boolean {
  const [name = '', ...others] = text.split(' ');
  return /^\D/.test(name) && others.some((word) => /^v?\d/i.test(word) && DOTTED.test(word));
}

/** Whether a part goes on with what is in front of it, going by how it begins without its brackets. */
function isAside(part: string, text: string): boolean {
  const spoken = part.replace(/\([^()]*\)|\[[^[\]]*\]/g, ' ').trim();
  // `Cisco IOS Software, C2960 Software, Version 15.0`: the hardware the system is made for.
  const isPlatform = / software$/i.test(spoken) && /^cisco /i.test(text);
  return spoken === '' || isPlatform || DETAIL_START.test(spoken) || DATE.test(spoken);
}

function isDetail(text: string, products: readonly Product[]): boolean {
  if (isNumberedName(text)) return false;
  // The browser, unless the product has a release called so, as the Mule runtime has.
  if (/\bedge\b/i.test(text) && !products.some(({ terms }) => terms.vocabulary.has('edge'))) {
    return false;
  }
  const hasModels = products.some((product) => product.hasModels);
  return isKnownText(text, products, hasModels ? MODEL_WORDS : FILLER);
}

/**
 * The release that known words name beside the one answered: `22.04` behind `Ubuntu 20.04`. A finer or
 * looser form of the same release is none.
 */
function nameOtherRelease(
  index: SnapshotIndex,
  text: string,
  { covered, products: [product, ...others] }: Entry,
): string | undefined {
  const numbered = text.split(' ').filter((word) => /\d/.test(word));
  if (!product || others.length > 0 || covered.size === 0) return;
  if (numbered.length === 0 || !numbered.every((word) => DOTTED.test(word))) return;
  const named = [...toEntry(resolve(index, product.name, text)).covered];
  const isAnswered = (cycle: Cycle) =>
    covered.has(cycle) || [...covered].some((own) => isSameRelease(own, cycle));
  return named.length === 0 || named.some(isAnswered) ? undefined : `${product.label} ${text}`;
}

/** Whether a text begins with a name that begins with a number: `7-Zip 19`, and not `25 Mar 2021`. */
function isNumberedName(text: string): boolean {
  const [first = ''] = text.split(' ');
  return /^\d+-?\p{L}{2,}$/u.test(first) && !MEASURE.test(first);
}

/** Whether the answer already covers an entry: as its host, or as a release it names. */
function isCovered(other: Resolution, answer: Entry, { host }: Resolution): boolean {
  const { covered, products } = toEntry(other);
  const [product] = products;
  if (host && product === host.product) {
    return !host.cycle || covered.size === 0 || covered.has(host.cycle);
  }
  if (!products.some((candidate) => answer.products.includes(candidate))) return false;
  if (other.outcome === 'cycle_not_found') return false;
  return covered.size === 0 || [...covered].some((cycle) => answer.covered.has(cycle));
}

/** Whether a text beside an answered product names a release of something else, and not of its host. */
function namesOther(other: Resolution, answer: Entry, { host }: Resolution): boolean {
  const { covered, products } = toEntry(other);
  if (answer.covered.size === 0 || covered.size === 0) return false;
  return !products.some(
    (product) =>
      answer.products.includes(product) || product === host?.product || product.name === KERNEL,
  );
}

function namesRelease(found: Resolution): boolean {
  return toEntry(found).covered.size > 0;
}

function toEntry(found: Resolution): Entry {
  switch (found.outcome) {
    case 'matched':
      return { products: [found.product], covered: new Set([found.cycle]) };
    case 'ambiguous_cycle':
      return { products: [found.product], covered: new Set(found.cycles) };
    case 'ambiguous_product':
      return {
        products: found.candidates.map(({ product }) => product),
        covered: new Set(found.candidates.flatMap(({ hit }) => cyclesOf(hit))),
      };
    case 'cycle_not_found':
    case 'version_needed':
      return { products: [found.product], covered: new Set() };
    case 'product_not_found':
      return { products: [], covered: new Set() };
    default:
      return found satisfies never;
  }
}
