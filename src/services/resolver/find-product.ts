/**
 * @fileoverview Finds the product a text names. The rules run in a fixed order and the first that
 * applies wins. Every word in front of the version has to be explained by the product, by its own
 * releases, or by a short list of qualifiers, because a wrong match is worse than a miss.
 * @module services/resolver/find-product
 */

import type { Product, SnapshotIndex } from '@/services/snapshot/snapshot-types.js';
import { findsCycle } from './cycle-hit.js';
import { findImage } from './find-image.js';
import { findModel, isCloudModelId, type ModelSearch, searchModels } from './find-model.js';
import {
  cpeKey,
  isCpe,
  isPurl,
  ociImagePath,
  type PackageUrl,
  parseCpe,
  parsePurl,
} from './identifiers.js';
import { nameKeysAt } from './name-keys.js';
import {
  compact,
  contract,
  fold,
  joinText,
  looksLikeVersion,
  modelTokens,
  words,
} from './normalize.js';
import {
  type HitDetails,
  TEXT,
  toIdentifierHit,
  toMiss,
  toProductHit,
  withSystem,
} from './product-hit.js';
import { readCycle, readCycles } from './read-cycle.js';
import {
  CPE_PRODUCTS,
  CYCLE_ALIASES,
  CYCLE_PREFIXES,
  EDITION_WORDS,
  FLOATING_WORDS,
  JAVA_GROUP_NAMES,
  JAVA_VENDOR_MARKERS,
  JAVA_WORDS,
  MODEL_NOISE,
  ORACLE_DATABASE,
  ORACLE_JDK_RUNTIME,
  QUALIFIERS,
  SEPARATE_MAC_EDITIONS,
  SEPARATE_PRODUCT_WORDS,
  SYSTEM_PURL_TYPES,
} from './resolver-tables.js';
import type { InputForm, ProductHit } from './resolver-types.js';
import { splitRange } from './version-range.js';
import { findByYear, isYearName, needsYear, orServer, suggestByYear } from './year-names.js';

const MAX_NAME_WORDS = 5;

/** A vendor with more products than this says nothing about which one is meant. */
const MAX_VENDOR_PRODUCTS = 12;

/** A part of a name, up to a space or to a sign that can stand in front of a version. */
const NAME_PIECE = /[^\s,;:/()<>=~^!|&–—-]+/g;

const IMAGE_TAG = /^\w[\w.-]*$/;

const MISS: ProductHit = { kind: 'none', closest: [] };

/** Finds the product `text` names. `version` is the caller's separate version text. */
export function findProduct(index: SnapshotIndex, text: string, version: string): ProductHit {
  if (isCpe(text)) return findCpe(index, text, version);
  if (isPurl(text)) return findPurl(index, text, version);
  const listed = findPackageVersion(index, text, version);
  if (listed) return listed;
  // The rules for phrases take the text apart at the signs that make a range of it.
  const ranged = version === '' ? splitRange(text, findNameEnd(index, text)) : undefined;
  if (ranged) return findProduct(index, ranged.name, ranged.range);
  const exact = index.names.get(compact(text));
  if (exact) {
    const products = exact.map((product) => orServer(index, product, version));
    return toNamedHit(index, products, text, { phrase: '', source: TEXT, version });
  }
  const database = index.byName.get('oracle-database');
  if (database && ORACLE_DATABASE.test(contract(joinText(text, version)))) {
    const phrase = text.slice('oracle'.length).trim();
    return toProductHit([database], { phrase, source: TEXT, version });
  }
  return findImage(index, text, version) ?? findPhrase(index, text, version);
}

/** Where the longest name at the front of a text ends: behind the 9 in `BIND 9, 9.18.24`. */
function findNameEnd(index: SnapshotIndex, text: string): number {
  const pieces = [...text.matchAll(NAME_PIECE)];
  const keyAt = (at: number) => pieces[at] && compact(pieces[at][0]);
  const keys = nameKeysAt(index, keyAt, 0, pieces.length);
  const last = pieces[keys.findLastIndex((key) => index.names.has(key))];
  return last ? last.index + last[0].length : 0;
}

/* ---------- identifiers ---------- */

/**
 * `node@20.11.0` and `@angular/core@15.2.0`, as npm and Homebrew print an installed package. The name is
 * the product's own or that of its npm package. Undefined for any other name before the sign.
 */
function findPackageVersion(
  index: SnapshotIndex,
  text: string,
  version: string,
): ProductHit | undefined {
  const parts = /^(?<name>(?:@[^@/\s]+\/)?[^@/:\s]+)@(?<number>v?\d[^@\s]*)$/.exec(text)?.groups;
  if (!parts?.name || !parts.number) return;
  const products =
    index.names.get(compact(parts.name)) ?? index.purl.get(`pkg:npm/${parts.name.toLowerCase()}`);
  return products && toProductHit(products, { phrase: parts.number, source: TEXT, version });
}

function findCpe(index: SnapshotIndex, text: string, version: string): ProductHit {
  const cpe = parseCpe(text);
  const update = cpe.update.replace(/_/g, ' ');
  const source: InputForm = { kind: 'cpe' };

  // Microsoft puts the release in the product name: windows_10_22h2, windows_server_2019.
  const windows = /^windows_(?<server>server_)?(?<release>\d.*|xp|vista|nt.*)$/.exec(cpe.product);
  if (cpe.vendor === 'microsoft' && windows?.groups?.release) {
    const product = index.byName.get(windows.groups.server ? 'windows-server' : 'windows');
    const release = windows.groups.release.replace(/_/g, ' ');
    const phrase = joinText(release, cpe.version, update);
    return toProductHit(product ? [orServer(index, product, phrase)] : [], {
      phrase,
      source,
      version,
    });
  }

  const known = index.byName.get(CPE_PRODUCTS.get(cpeKey(cpe)) ?? '');
  const listed = index.cpe.get(cpeKey(cpe)) ?? (known && [known]);
  if (listed) {
    const isForMac =
      /^mac/.test(cpe.targetSoftware) && listed.some(({ name }) => SEPARATE_MAC_EDITIONS.has(name));
    const rest = joinText(update, isForMac ? 'for mac' : '');
    const own = cpe.version ? { phrase: joinText(cpe.version, rest), version } : undefined;
    const details = { ...(own ?? { phrase: '', version: joinText(version, rest) }), source };
    const [product] = listed;
    return toIdentifierHit(
      index,
      listed,
      product ? withSystem(product, details, cpe.targetSoftware) : details,
    );
  }
  return { kind: 'none', closest: index.names.get(compact(cpe.product.replace(/_/g, ' '))) ?? [] };
}

function findPurl(index: SnapshotIndex, text: string, version: string): ProductHit {
  const purl = parsePurl(text);
  const { base, distro, name, path, type } = purl;
  if (type === 'docker' || type === 'oci') {
    const host = type === 'docker' && purl.repository ? `${purl.repository}/` : '';
    const image = type === 'oci' ? ociImagePath(purl) : `${host}${path}`;
    return findImage(index, joinReference(image, purl), version, true) ?? MISS;
  }

  const details: HitDetails = {
    phrase: purl.version,
    source: { kind: 'purl', base, type, ...(distro && { distro }) },
    version,
  };
  const listed = index.purl.get(base);
  if (listed) return toIdentifierHit(index, listed, details);

  if (SYSTEM_PURL_TYPES.has(type)) {
    for (const spelling of new Set([name, withoutVersion(name)])) {
      const named = index.names.get(compact(spelling)) ?? index.packages.get(spelling);
      if (named?.length === 1) return toProductHit(named, details);
    }
  }
  const named = index.names.get(compact(name)) ?? [];
  return { kind: 'none', closest: named.length === 1 ? named : [] };
}

/** The version of an image is a tag or a digest. An `oci` purl has the tag beside its digest. */
function joinReference(image: string, { tag, type, version }: PackageUrl): string {
  const isTag = version !== '' && !version.startsWith('sha256:');
  if (isTag) return `${image}:${version}`;
  const named = type === 'oci' && tag && IMAGE_TAG.test(tag) ? `:${tag}` : '';
  return `${image}${named}${version && `@${version}`}`;
}

/** `postgresql-15` and `python3.10` without the number. */
function withoutVersion(name: string): string {
  let end = name.length;
  while (end > 0 && /[\d.-]/.test(name[end - 1] ?? '')) end--;
  return name.slice(0, end);
}

/* ---------- names ---------- */

/** A name that covers several Java distributions is settled by the vendor the text names. */
function toNamedHit(
  index: SnapshotIndex,
  products: readonly Product[],
  text: string,
  details: HitDetails,
): ProductHit {
  const vendor =
    products.length > 1 ? findJavaVendor(index, joinText(text, details.version)) : undefined;
  return toProductHit(vendor && products.includes(vendor) ? [vendor] : products, details);
}

function findJavaVendor(index: SnapshotIndex, text: string): Product | undefined {
  const named = JAVA_VENDOR_MARKERS.filter(([pattern]) => pattern.test(text));
  const [first, ...others] = named;
  if (first) return others.length === 0 ? index.byName.get(first[1]) : undefined;
  return ORACLE_JDK_RUNTIME.test(text) ? index.byName.get('oracle-jdk') : undefined;
}

/** Finds a name at the front of a phrase, then a model anywhere in it, then a lone vendor. */
function findPhrase(index: SnapshotIndex, text: string, version: string): ProductHit {
  if (isCloudModelId(text)) {
    return toMiss(findNamesWithin(index, text.replace(/[.@/:]/g, ' ')));
  }
  const pieces = splitPieces(index, text);
  const closest: Product[] = [];
  const turnedDown = new Set<Product>();
  let unmatchedModel: ProductHit | undefined;
  let devices: ModelSearch | undefined;
  const findDevices = () => {
    devices ??= searchDevices(index, text, version);
    return devices;
  };

  for (const { count, name, named } of listFronts(index, pieces)) {
    const rest = pieces.slice(count).join(' ');
    const beside = joinText(rest, version);
    const products =
      named?.map((product) => orServer(index, product, beside)) ??
      [findByYear(index, name, beside)].filter((product) => product !== undefined);
    const [product, ...others] = products;
    if (!product) {
      const suggested = suggestByYear(index, name, beside);
      if (suggested) closest.push(suggested);
      continue;
    }
    const phrase = withoutLinux(product, rest);
    const details: HitDetails = { phrase, source: TEXT, version };

    if (others.length > 0) {
      const hit = toNamedHit(index, products, text, details);
      const isVendor = hit.kind === 'product';
      if (isVendor || isExplained(product, phrase, JAVA_WORDS)) return hit;
    } else if (product.hasModels) {
      const hit = toProductHit(products, details);
      if (findModel(product, joinText(phrase, version)).kind !== 'none') return hit;
      if (findModel(product, phrase).kind !== 'none') return hit;
      if (isExplained(product, phrase) || namesUnknownModel(product, phrase))
        unmatchedModel ??= hit;
    } else if (turnedDown.has(product)) {
      // `BIND 9 Exporter 0.7` is no BIND 9, so it is no release 9 of `BIND` either.
      continue;
    } else if (isExplained(product, phrase) && !isSeparateProduct(product, phrase)) {
      if (!findsCycle(readCycle(index, product, phrase, version))) {
        const models = findDevices();
        const [model, ...otherModels] = models.kind === 'products' ? models.products : [];
        if (model && otherModels.length === 0 && models.kind === 'products' && models.namesModel) {
          return toProductHit([model], { phrase: text, source: TEXT, version });
        }
      }
      return toProductHit(products, details);
    }
    closest.push(...products);
    // Without a version of its own the rest only describes the product: `SQLite 3 database`.
    if (/\d/.test(rest)) turnedDown.add(product);
  }

  const models = findDevices();
  if (models.kind === 'products') {
    const phrase = models.namesModel ? text : '';
    return toProductHit(models.products, { phrase, source: TEXT, version });
  }
  if (unmatchedModel) return unmatchedModel;
  closest.push(...models.closest);
  return closest.length > 0
    ? toMiss([...closest, ...findNamesWithin(index, text)])
    : findVendor(index, text, version);
}

/** The front of a phrase that can be a name. */
interface NamedFront {
  /** How many pieces of the phrase it takes up. */
  readonly count: number;
  readonly name: string;
  /** Absent for a word that names a product only beside a year of it. */
  readonly named: readonly Product[] | undefined;
}

/**
 * The fronts of a phrase that are names, the longest first. Pieces past the length of the longest
 * name in the catalog are not looked at.
 */
function listFronts(index: SnapshotIndex, pieces: readonly string[]): NamedFront[] {
  const fronts: NamedFront[] = [];
  const spoken: string[] = [];
  let key = '';
  for (const [at, piece] of pieces.entries()) {
    key += compact(piece);
    if (key.length > index.longestName) break;
    spoken.push(...words(piece));
    const name = pieces.slice(0, at + 1).join(' ');
    const named = index.names.get(key) ?? findWithoutVendor(index, spoken);
    if (named || needsYear(name)) fronts.push({ count: at + 1, name, named });
  }
  return fronts.toReversed();
}

/**
 * Searches for a model in both fields, then in the text alone when that names one: the version sent
 * with a device is often that of its system, `Galaxy S21` with `Android 14`.
 */
function searchDevices(index: SnapshotIndex, text: string, version: string): ModelSearch {
  const both = searchModels(index, joinText(text, version));
  if (both.kind === 'products' || version === '') return both;
  const alone = searchModels(index, text);
  return alone.kind === 'products' && alone.namesModel ? alone : both;
}

/**
 * Splits a phrase at spaces and punctuation, and a name from the number joined to it: `nginx/1.24`,
 * `postgresql-13`, `centos7`. Names that hold a number stay whole, as `log4j` and `db2` do.
 */
function splitPieces(index: SnapshotIndex, text: string): string[] {
  const isName = (part: string) => index.names.has(compact(part));
  return text
    .replace(/\((?:tm|r)\)/gi, '')
    .replace(/[(),;:="]/g, ' ')
    .split(/\s+/)
    .filter((piece) => compact(piece) !== '')
    .flatMap((piece) => {
      const separated = /^(?<name>.*?[^\d])[-/_](?<rest>v?\d.*)$/.exec(piece)?.groups;
      if (separated?.name && separated.rest) return [separated.name, separated.rest];
      const numbered = /^(?<name>[\w+]*\w)[-/_](?<rest>v?\d.*)$/.exec(piece)?.groups;
      if (numbered?.name && numbered.rest && isName(numbered.name)) {
        return [numbered.name, numbered.rest];
      }
      const joined = /^(?<name>[a-z]{2,})(?<rest>\d.*)$/i.exec(piece)?.groups;
      if (!joined?.name || !joined.rest || isName(piece)) return [piece];
      const isJoined = isName(joined.name) || isYearName(joined.name, joined.rest);
      return isJoined ? [joined.name, joined.rest] : [piece];
    });
}

/** Looks a name up without the vendor or other tag of the product in front of it: `Elastic Kibana`. */
function findWithoutVendor(
  index: SnapshotIndex,
  spoken: readonly string[],
): readonly Product[] | undefined {
  for (let count = 1; count < Math.min(spoken.length, MAX_NAME_WORDS); count++) {
    const tagged = index.byTag.get(spoken.slice(0, count).join(''));
    if (!tagged) continue;
    const key = spoken.slice(count).join('');
    const own = index.names.get(key)?.filter((product) => tagged.includes(product)) ?? [];
    if (own.length === 0) continue;
    // `Microsoft OpenJDK` is its build of OpenJDK, but IBM's own Java is not its OpenJDK build.
    const isJavaGroup = JAVA_GROUP_NAMES.some((group) => compact(group) === key);
    return isJavaGroup && key !== 'openjdk' ? index.names.get(key) : own;
  }
  return;
}

/** `Debian GNU/Linux 12`, `Photon OS`: after a system's name, both are part of the name. */
function withoutLinux(product: Product, phrase: string): string {
  return product.category === 'os'
    ? phrase.replace(/^(?:(?:gnu[/ ])?linux|os)(?:\s|$)/i, '').trim()
    : phrase;
}

/** Whether every word before the first version-like one leaves the product what it is. */
function isExplained(
  product: Product,
  phrase: string,
  alsoKnown: ReadonlySet<string> = new Set(),
): boolean {
  const { names, vocabulary } = product.terms;
  const prefix = CYCLE_PREFIXES.get(product.name);
  // The name of a cycle can hold another product's: `dotnet8` of AWS Lambda.
  if (namesCycle(product, phrase)) return true;
  for (const token of contract(phrase).split(/[\s/]+/)) {
    const word = trimPunctuation(token);
    if (word === '') continue;
    const joined = names.find((name) => word.startsWith(name));
    if (looksLikeVersion(word) || CYCLE_ALIASES.get(product.name)?.has(word)) return true;
    // `pc.7.3.1.18` is a version of Prism Central as `pc.7.3` is the name of its cycle.
    if (prefix && word.startsWith(prefix) && /^\d/.test(word.slice(prefix.length))) return true;
    if (joined && /^[-/]?v?\d/.test(word.slice(joined.length))) return true;
    const isKnown =
      QUALIFIERS.has(word) ||
      FLOATING_WORDS.has(word) ||
      vocabulary.has(word) ||
      alsoKnown.has(word) ||
      names.includes(compact(word)) ||
      (word === 'os' && product.category === 'os') ||
      EDITION_WORDS.get(product.name)?.has(word);
    if (isKnown) continue;
    return /\d/.test(word) && namesCycle(product, word);
  }
  return true;
}

function namesCycle(product: Product, text: string): boolean {
  const key = compact(text);
  return product.cycles.some(({ keys }) => keys.name === key);
}

/**
 * Whether a word after the version still makes it another product: `Windows 10 Mobile`, `HAProxy 2.8
 * Enterprise`. Words in front of the version are {@link isExplained}'s to judge.
 */
function isSeparateProduct(product: Product, phrase: string): boolean {
  const separate = SEPARATE_PRODUCT_WORDS.get(product.name);
  return words(phrase).some(
    (word) =>
      separate?.has(word) ||
      (word === 'enterprise' &&
        !product.terms.nameWords.has(word) &&
        !product.terms.vocabulary.has(word) &&
        !EDITION_WORDS.get(product.name)?.has(word)),
  );
}

/** Whether the phrase can only be a model of this product that the catalog lacks: `iPhone 20`. */
function namesUnknownModel(product: Product, phrase: string): boolean {
  return modelTokens(phrase).every(
    (token) => /\d/.test(token) || MODEL_NOISE.has(token) || product.terms.vocabulary.has(token),
  );
}

/**
 * A vendor and at most a version. Several products with that version are candidates, and so are all
 * products of a small vendor when none has it. A single product is only a suggestion, since the vendor
 * may have others the catalog lacks.
 */
function findVendor(index: SnapshotIndex, text: string, version: string): ProductHit {
  const spoken = words(text);
  const vendor = index.vendors.get(spoken.filter((word) => !/^\d/.test(word)).join(''));
  if (!vendor) return toMiss(findNamesWithin(index, text));
  const phrase = spoken.filter((word) => /^\d/.test(word)).join(' ');
  const withVersion =
    joinText(phrase, version) === ''
      ? []
      : readCycles(index, vendor, phrase, version)
          .filter(({ hit }) => findsCycle(hit))
          .map(({ product }) => product);
  const isSmall = vendor.length <= MAX_VENDOR_PRODUCTS;
  const products = withVersion.length === 0 && isSmall ? vendor : withVersion;
  return products.length > 1
    ? toProductHit(products, { phrase, source: TEXT, version })
    : toMiss(products);
}

/** Products whose names stand anywhere in the text, for the message of a miss. */
function findNamesWithin(index: SnapshotIndex, text: string): Product[] {
  const spoken = words(text);
  const found: Product[] = [];
  for (const start of spoken.keys()) {
    const keys = nameKeysAt(index, (at) => spoken[at], start, MAX_NAME_WORDS);
    for (const name of keys.toReversed()) {
      const [product, ...others] = (name.length > 2 && index.names.get(name)) || [];
      if (product && others.length === 0) found.push(product);
    }
  }
  return found;
}

function trimPunctuation(token: string): string {
  const word = fold(token);
  const isPart = (char: string | undefined) => /[\p{L}\p{N}+]/u.test(char ?? '');
  let start = 0;
  let end = word.length;
  while (start < end && !isPart(word[start]) && word[start] !== '.') start++;
  while (end > start && !isPart(word[end - 1])) end--;
  return word.slice(start, end);
}
