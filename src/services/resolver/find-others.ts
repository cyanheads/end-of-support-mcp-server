/**
 * @fileoverview Finds what a text lists behind the product it was read as: `nginx 1.18, postgres 12`.
 * Only the first gets an answer, so the caller has to be told of the rest, whether the catalog knows
 * it or not. What only describes the first is left out as far as it can be told.
 * @module services/resolver/find-others
 */

import type { Cycle, Product, SnapshotIndex } from '@/services/snapshot/snapshot-types.js';
import { isSameRelease } from './build-number.js';
import { cyclesOf } from './cycle-hit.js';
import { findCycle } from './find-cycle.js';
import { isIdentifier, splitIdentifiers } from './identifiers.js';
import { inventoryRows } from './inventory-rows.js';
import { isKnownText, isSystemDetail } from './known-words.js';
import { splitList } from './list-parts.js';
import { words } from './normalize.js';
import { isOsRelease } from './os-release.js';
import { resolve } from './resolve.js';
import { DEVICE_ATTRIBUTES, MODEL_NOISE, NETWORK_WORDS } from './resolver-tables.js';
import type { Resolution } from './resolver-types.js';
import { uncheckedLockEntries } from './version-range.js';

/** A version and nothing else: `22.04 LTS`, `v3.2`. */
const VERSION = /^v?\d+(?:\.(?:\d+|x))*[a-z]?(?: (?:lts|r2|sp\d))*$/i;

/** A version within a part. A date or a time is none. */
const DOTTED = /^(?:[a-z]+)?v?\d+(?:\.(?:\d+|x))*[a-z]?$/i;

/** A banner clause that continues the entry in front of it: `for Linux`, `on linux`, `by Zend`. */
const CLAUSE_START = /^(?:by|for|from|on|running|using|with)(?: |$)/i;

/** A release, patch, or build detail: `build afdd53b`, `version 22H2`, `Release Candidate 1`, `CU18`. */
const RELEASE_DETAIL =
  /^(?:(?:service pack|os build|release candidate|update rollup|security update|cumulative update|patch (?:level|set|release)|released|rtm|gdr)(?: |$|-)|(?:cu|kb|sp)[ #-]?\d|(?:build|client|patch|rel|release|rev|revision|update|ver|version)(?:(?:: |[# ."-]?)v?\d|(?: |: )(?:(?=[a-f]{0,39}\d)[\da-f]{6,40}\b|(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]* \d)))/i;

/** A hardware spec detail: `Memory 16 GB`, `Storage 128 GB`, `Serial Number ...`, `Chip Apple M2`. */
const SPEC_DETAIL =
  /^(?:(?:memory|storage)(?:: | )\d+(?:\.\d+)? ?-?(?:[kmgt]i?b|bit|ram|ssd|hdd|nvme)\b|serial(?:: | (?:number\b|no\.?|#|(?=[a-z\d-]{0,39}\d)[a-z\d-]{1,40}\b))|(?:processor|chip)(?:: | )(?:\d+(?:\.\d+)? ?-?(?:ghz|mhz|cores?)\b|(?:apple|intel|amd|qualcomm|snapdragon|arm|m\d)\b))/i;

/** Words of a banner about how a program was built or may be used. */
const BANNER =
  /\b(?:arguments|built|compiled|configure[ds]?|disabled|enabled|licensed?|warranty)\b|\bruntime environment\b|\b(?:client|j9|openj9|server) vm\b|\bzend (?:engine|opcache)\b/i;

/** A line with a name in front: `Redis: 6`, `Release: 22.04`, `"serverVersion":{...}`. */
const LINE = /^(?:"(?<quotedKey>[^":\n]{1,40})": ?|(?<plainKey>[^:]{1,40}): )(?<value>.*)$/;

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
  'containers',
  'context',
  'cpus',
  'date',
  'description',
  'distributor',
  'driver',
  'encoding',
  'experience',
  'experimental',
  'factory',
  'family',
  'features',
  'hostname',
  'id',
  'image',
  'images',
  'jvm',
  'kernel',
  'license',
  'locale',
  'manufacturer',
  'memory',
  'mode',
  'model',
  'name',
  'number',
  'os',
  'paused',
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
  'state',
  'status',
  'stopped',
  'tag',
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
  'before',
  'below',
  'better',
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
  'since',
  'some',
  'thanks',
  'that',
  'this',
  'too',
  'under',
  'up',
]);

const MODEL_WORDS: ReadonlySet<string> = new Set([...FILLER, ...MODEL_NOISE, ...NETWORK_WORDS]);

const DEVICE_WORDS: ReadonlySet<string> = new Set([...MODEL_WORDS, ...DEVICE_ATTRIBUTES]);

/** A number that counts or measures something, and is no name as `7-Zip` is: `64-bit`, `128GB`, `7.7GiB`. */
const MEASURE = /^\d+(?:\.\d+)?-?(?:bit|cores?|[kmgt]i?b|hz|inch|mhz|ghz|mm|nd|rd|st|th|w)$/i;

/** A line of a system about its kernel is no other product. */
const KERNEL = 'linux';

const GEM_OPTION_KEYS =
  'require|groups?|platforms?|source|git|branch|tag|ref|path|github|glob|install_if|type';

/** Gemfile keyword or hashrocket options that follow version bounds on one `gem` line. */
const GEM_OPTION = new RegExp(`^(?:(?:${GEM_OPTION_KEYS}):|:(?:${GEM_OPTION_KEYS})\\s*=>)`, 'i');

/** What a part of the text turned out to be an entry of, for the parts behind it. */
interface Entry {
  readonly covered: ReadonlySet<Cycle>;
  readonly products: readonly Product[];
}

/**
 * The parts of a list, as written, that `found` says nothing about. A version that stands alone gets
 * the name of the product it belongs to. Only inventory checks report installed systems.
 */
export function findOthers(
  index: SnapshotIndex,
  text: string,
  found: Resolution,
  source: 'product' | 'inventory' = 'product',
): string[] {
  return listOthers(index, text, found, source);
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
  return listOthers(index, version, found, 'version');
}

function directOthers(text: string, found: Resolution, isVersion: boolean): string[] | undefined {
  if (isIdentifier(text)) return [...new Set(splitIdentifiers(text).slice(1))];
  if (isOsRelease(text)) return [];
  if (isVersion && 'product' in found) return uncheckedLockEntries(text, found.product);
  return;
}

function listOthers(
  index: SnapshotIndex,
  text: string,
  found: Resolution,
  source: 'product' | 'inventory' | 'version',
): string[] {
  const isVersion = source === 'version';
  const trimmed = text.trim();
  const direct = directOthers(trimmed, found, isVersion);
  if (direct) return direct;
  const rows = isVersion
    ? inventoryRows(
        trimmed,
        index,
        'product' in found
          ? [found.product]
          : found.outcome === 'ambiguous_product'
            ? found.candidates.map(({ product }) => product)
            : undefined,
      )
    : undefined;
  if (rows?.unchecked) return rows.unchecked;
  if (rows?.others === '') return [];
  const fullOutput = rows?.fullOutput ? rows.others : undefined;
  if (fullOutput !== undefined) {
    const outputDirect = directOthers(fullOutput, found, true);
    if (outputDirect) return outputDirect;
  }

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
  const contextText = fullOutput ?? trimmed;
  const parts = splitList(fullOutput ?? (rows ? rows.others : text));
  const first = parts[0]?.text ?? '';
  let inGemLine = isVersion && /^gem\s+["'][\w.-]+["']/i.test(first);
  // `Python version: 3.8` in front of `Django version: 3.2`, and not of a program's `Go version: 1.20`.
  const isTable = /\bversion$/i.test(parseLine(first)?.key ?? '');
  let before = '';
  if (
    (!rows || fullOutput !== undefined) &&
    !(isVersion && namesOther(index, first, read(first), answer, found))
  ) {
    parts.shift();
    before = first;
  }
  // Unchecked OS text can have a second version after a comma, just like any other list entry.
  if (source === 'inventory' && found.uncheckedSystem) others.push(found.uncheckedSystem);
  for (const { link, newline, text: written, debianAlternative } of parts) {
    if (newline) inGemLine = false;
    const front = before;
    before = written;
    const last = others.at(-1);

    if (debianAlternative) {
      others.push(written);
      continue;
    }
    if (inGemLine && GEM_OPTION.test(written)) continue;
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
    if (
      link &&
      link !== '|' &&
      !/\d/.test(front) &&
      read(written).outcome === 'product_not_found'
    ) {
      if (last !== undefined) others[others.length - 1] = `${last} ${link} ${written}`;
      continue;
    }
    const line = readLine(written, isTable, known, read);
    if (!line || isAside(line.value, contextText)) continue;
    const { quoted, value } = line;
    const other = read(value);
    const isUnknown = other.outcome === 'product_not_found';
    if (
      !isOtherProductRelease(index, value, other, about, found) &&
      isDetail(value, about.products)
    ) {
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

function parseLine(part: string): { readonly key: string; readonly value: string } | undefined {
  const groups = LINE.exec(part)?.groups;
  const key = groups?.quotedKey ?? groups?.plainKey;
  return key !== undefined ? { key, value: groups?.value ?? '' } : undefined;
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
  // mongod prints an indented object, kept intact by splitList.
  if (/^build info:\s*\{[\s\S]*\}$/i.test(part)) return;
  // The name of a line with nothing behind it.
  if (/^[^:]{1,40}:$/.test(part)) return;
  const parsed = parseLine(part);
  if (!parsed) return { quoted: part, value: part };
  const { key, value } = parsed;
  if (NO_NAME.test(value)) return;

  const names = words(
    key
      .replace(/([a-z])([A-Z])/g, '$1 $2')
      .replace(/([A-Z]+)([A-Z][a-z]{2,})/g, '$1 $2')
      .replace(/[-_]/g, ' '),
  );
  const isSection = names.length === 1 && (names[0] === 'client' || names[0] === 'server');
  const isDetail = isSection || names.some((word) => DETAIL_KEYS.has(word));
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
  const spoken = part
    .replace(/\([^()]*\)|\[[^[\]]*\]/g, ' ')
    .replace(/ +/g, ' ')
    .trim();
  // `Cisco IOS Software, C2960 Software, Version 15.0`: the hardware the system is made for.
  const isPlatform = / software$/i.test(spoken) && /^cisco /i.test(text);
  return (
    spoken === '' ||
    isPlatform ||
    CLAUSE_START.test(spoken) ||
    isSystemDetail(spoken) ||
    RELEASE_DETAIL.test(spoken) ||
    SPEC_DETAIL.test(spoken) ||
    DATE.test(spoken)
  );
}

function isDetail(text: string, products: readonly Product[]): boolean {
  if (isNumberedName(text)) return false;
  // The browser, unless the product has a release called so, as the Mule runtime has.
  if (/\bedge\b/i.test(text) && !products.some(({ terms }) => terms.vocabulary.has('edge'))) {
    return false;
  }
  const isDevice = products.some((product) => product.category === 'device');
  const hasModels = products.some((product) => product.hasModels);
  const base = isDevice ? DEVICE_WORDS : hasModels ? MODEL_WORDS : FILLER;
  const alsoKnown = new Set<string>(base);
  for (const { terms } of products) {
    for (const name of terms.names) alsoKnown.add(name);
  }
  return isKnownText(text, products, alsoKnown);
}

/**
 * The release that known words name beside the one answered: `22.04` behind `Ubuntu 20.04`, `24H2`
 * behind `Windows 11 Pro 23H2`, `Ventura` behind `macOS Monterey`. A finer or looser form of the same
 * release is none.
 */
function nameOtherRelease(
  index: SnapshotIndex,
  text: string,
  { covered, products: [product, ...others] }: Entry,
): string | undefined {
  if (!product || others.length > 0 || covered.size === 0) return;
  if (MEASURE.test(text.replace(/ +/g, ''))) return;
  if (product.hasModels && !/\d/.test(text)) return;
  const resolved = resolve(index, product.name, text);
  if (!('product' in resolved) || resolved.product !== product) return;
  const named = [...toEntry(resolved).covered];
  const isAnswered = (cycle: Cycle) =>
    covered.has(cycle) || [...covered].some((own) => isSameRelease(own, cycle));
  return named.length === 0 || named.some(isAnswered) ? undefined : `${product.label} ${text}`;
}

/**
 * Whether a part names a release of a different product, excluding the host, an OS kernel behind an
 * OS, a cycle named directly by the answered product (as `nodejs18.x` is for `aws-lambda`), and an
 * OS whose name selects the answered cycle's variant (as `Windows 11` does for `nvidia:r560-windows`).
 */
function isOtherProductRelease(
  index: SnapshotIndex,
  text: string,
  other: Resolution,
  about: Entry,
  { host }: Resolution,
): boolean {
  const { covered, products } = toEntry(other);
  if (covered.size === 0) return false;
  const isOs = about.products.some((product) => product.category === 'os');
  if (
    products.some(
      (product) =>
        about.products.includes(product) ||
        product === host?.product ||
        (isOs && product.name === KERNEL) ||
        (!isOs &&
          product.category === 'os' &&
          [...about.covered].some((cycle) => cycle.keys.words.has(product.name))),
    )
  ) {
    return false;
  }
  const [own, ...rest] = about.products;
  if (own && rest.length === 0) {
    const direct = resolve(index, own.name, text);
    if (direct.outcome === 'matched' && direct.product === own && direct.by === 'name') {
      return false;
    }
  }
  return true;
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
function namesOther(
  index: SnapshotIndex,
  text: string,
  other: Resolution,
  answer: Entry,
  { host }: Resolution,
): boolean {
  const { covered, products } = toEntry(other);
  if (answer.covered.size === 0 || covered.size === 0) return false;
  if (
    products.some(
      (product) =>
        answer.products.includes(product) || product === host?.product || product.name === KERNEL,
    )
  ) {
    return false;
  }
  // A Lambda runtime or package requirement can also name a standalone catalog product.
  const [own, ...rest] = answer.products;
  if (!own || rest.length) return true;
  const hit = findCycle(index, own, text);
  if (own.name !== 'aws-lambda' && !('isRange' in hit && hit.isRange)) return true;
  return !cyclesOf(hit).some((cycle) => answer.covered.has(cycle));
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
