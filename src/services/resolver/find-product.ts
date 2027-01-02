/**
 * @fileoverview Finds the product a text names. The rules run in a fixed order and the first that
 * applies wins. Every word in front of the version has to be explained by the product, by its own
 * releases, or by a short list of qualifiers, because a wrong match is worse than a miss.
 * @module services/resolver/find-product
 */

import type { Product, SnapshotIndex, Vendor } from '@/services/snapshot/snapshot-types.js';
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
import { findLeadingAppleHardwareId, withoutPackageVersion } from './list-parts.js';
import { nameKeysAt } from './name-keys.js';
import {
  compact,
  contract,
  fold,
  isDottedNumber,
  joinText,
  looksLikeVersion,
  modelTokens,
  words,
} from './normalize.js';
import { findNamedProduct } from './other-product.js';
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
  ARCH_LOCALE_GROUP,
  CPE_PRODUCTS,
  CYCLE_ALIASES,
  CYCLE_PREFIXES,
  DEVICE_ATTRIBUTES,
  EDITION_WORDS,
  FLOATING_WORDS,
  JAVA_GROUP_NAMES,
  JAVA_TAG,
  JAVA_VENDOR_MARKERS,
  JAVA_WORDS,
  MODEL_NOISE,
  ORACLE_DATABASE,
  ORACLE_JDK_RUNTIME,
  QUALIFIERS,
  SEPARATE_LIFECYCLE_COMPONENTS,
  SEPARATE_MAC_EDITIONS,
  SEPARATE_PRODUCT_WORDS,
  SYSTEM_PURL_TYPES,
} from './resolver-tables.js';
import type {
  AppleHardwareFamily,
  InputForm,
  ProductHit,
  SeparateLifecycle,
} from './resolver-types.js';
import { splitRange } from './version-range.js';
import { findByYear, isYearName, needsYear, orServer, suggestByYear } from './year-names.js';

const MAX_NAME_WORDS = 5;

/** A vendor with more products than this says nothing about which one is meant. */
const MAX_VENDOR_PRODUCTS = 12;

/** A part of a name, up to a space or to a sign that can stand in front of a version. */
const NAME_PIECE = /[^\s,;:/()<>=~^!≥≤≠|&–—-]+/g;

const IMAGE_TAG = /^\w[\w.-]*$/;

/** Homebrew formula version: one or two numeric parts (`node@18`, `postgresql@14`, `python@3.9`). */
const HOMEBREW_VERSION = /^\d+(?:\.\d+)?$/;

const MISS: ProductHit = { kind: 'none', closest: [] };

/** Leading spoken bound words that may precede a product name: `Minimum Python version: 3.8`. */
const LEADING_RANGE_WORD =
  /^(?<bound>at (?:least|most)|up to|minimum|min|maximum|max) (?<rest>.+)$/i;

/** Apple hardware identifier families whose device products are tracked in the catalog. */
const TRACKED_HARDWARE_PRODUCTS: ReadonlyMap<AppleHardwareFamily, string> = new Map([
  ['ipad', 'ipad'],
  ['iphone', 'iphone'],
  ['watch', 'apple-watch'],
]);

/** Finds the product `text` names. `version` is the caller's separate version text. */
export function findProduct(index: SnapshotIndex, text: string, version: string): ProductHit {
  if (isCpe(text)) return findCpe(index, text, version);
  if (isPurl(text)) return findPurl(index, text, version);
  const hardwareId = findLeadingAppleHardwareId(text);
  if (hardwareId) {
    const trackedName = TRACKED_HARDWARE_PRODUCTS.get(hardwareId.family);
    const tracked = trackedName ? index.byName.get(trackedName) : undefined;
    return tracked
      ? toProductHit([tracked], { phrase: text, source: TEXT, version })
      : { kind: 'none', closest: [], hardwareId };
  }
  const listed = findPackageVersion(index, text, version);
  if (listed) return listed;
  // The rules for phrases take the text apart at the signs that make a range of it.
  const ranged =
    version === '' ||
    /[<>~^≥≤≠+]|!=|\b(?:or|and|at least|at most|up to|minimum|min|maximum|max|through)\b/i.test(
      text,
    )
      ? (splitRange(text, findNameEnd(index, text)) ??
        (version === '' ? splitLeadingBound(index, text) : undefined))
      : undefined;
  if (ranged && version === '') return findProduct(index, ranged.name, ranged.range);
  if (
    ranged &&
    /^(?:[<>~^≥≤≠!]|(?:at (?:least|most)|up to|minimum|min|maximum|max)\b)/i.test(ranged.range)
  ) {
    const products = index.names.get(compact(ranged.name));
    if (products)
      return toNamedHit(index, products, text, { phrase: ranged.range, source: TEXT, version });
  }
  const exact = index.names.get(compact(text));
  if (exact) {
    const products = exact.map((product) => orServer(index, product, version));
    const [product, ...others] = products;
    if (product && others.length === 0) {
      const separateLifecycle = findSeparateLifecycle(product, version);
      if (separateLifecycle) return { kind: 'none', closest: [], separateLifecycle };
      if (isSeparateProduct(index, product, '', version)) {
        return { kind: 'none', closest: [product] };
      }
    }
    return toNamedHit(index, products, text, { phrase: '', source: TEXT, version });
  }
  if (text.includes(':')) {
    const end = text.indexOf(' ');
    const id = end < 0 ? text : text.slice(0, end);
    const repology = index.repology.get(id.toLowerCase());
    if (repology) {
      const phrase = end < 0 ? '' : text.slice(end + 1);
      const products = phrase
        ? repology.filter(
            (product) =>
              isExplained(product, phrase) && !isSeparateProduct(index, product, phrase, version),
          )
        : repology;
      return products.length > 0
        ? toIdentifierHit(index, products, { phrase, source: TEXT, version })
        : toMiss(repology);
    }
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

/** Splits a bound-led requirement phrase (`Minimum Python version: 3.8`, `at least Python 3.8`). */
function splitLeadingBound(
  index: SnapshotIndex,
  text: string,
): { name: string; range: string } | undefined {
  const match = LEADING_RANGE_WORD.exec(text)?.groups;
  if (!match?.bound || !match.rest) return;
  const nameEnd = findNameEnd(index, match.rest);
  if (nameEnd <= 0) return;
  const name = match.rest.slice(0, nameEnd).trim();
  const tail = match.rest.slice(nameEnd).trim();
  if (!tail) return;
  const combined = `${name} ${match.bound}${tail.startsWith(':') ? tail : ` ${tail}`}`;
  return splitRange(combined, name.length);
}

/* ---------- identifiers ---------- */

/**
 * `node@20.11.0` and `@angular/core@15.2.0`, as npm and Homebrew print an installed package. Checks
 * `pkg:npm/<name>` in `index.purl` first at any version; falls back to `index.names` only for
 * 1- or 2-part Homebrew formula versions (`postgresql@14`, `python@3.9`). Any other name in
 * `index.names` returns a miss suggesting that product so npm client libraries (`mongodb@7.3.0`,
 * `redis@5.0.1`) never match the server product.
 */
function findPackageVersion(
  index: SnapshotIndex,
  text: string,
  version: string,
): ProductHit | undefined {
  const parts = /^(?<name>(?:@[^@/\s]+\/)?[^@/:\s]+)@(?<number>v?\d[^@\s]*)$/.exec(text)?.groups;
  if (!parts?.name || !parts.number) return;
  const details: HitDetails = { phrase: parts.number, source: TEXT, version };
  const npm = index.purl.get(`pkg:npm/${parts.name.toLowerCase()}`);
  if (npm) return toIdentifierHit(index, npm, details);
  const named = index.names.get(compact(parts.name));
  if (!named) return;
  if (HOMEBREW_VERSION.test(parts.number)) return toProductHit(named, details);
  return { kind: 'none', closest: named.length === 1 ? named : [] };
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
    for (const spelling of new Set([name, withoutPackageVersion(name)])) {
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

    if (others.length === 0) {
      const separateLifecycle = findSeparateLifecycle(product, joinText(phrase, version));
      if (separateLifecycle) return { kind: 'none', closest: [], separateLifecycle };
    }
    const javaWords = product.tags.includes(JAVA_TAG) ? JAVA_WORDS : undefined;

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
    } else if (
      isExplained(product, phrase, javaWords) &&
      // Keep the parentheses that separate a distribution from an edition outside it.
      !isSeparateProduct(index, product, text, version)
    ) {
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

  // A device brand may also name a vendor's entire catalog, including software.
  const last = pieces.at(-1);
  const number = last && isDottedNumber(last) ? last : '';
  if (version === '' || (!number && isDottedNumber(version))) {
    const brand = compact(number ? pieces.slice(0, -1).join(' ') : text);
    const vendor = index.vendors.get(brand);
    if (vendor && vendor.products.length > 1 && !index.names.has(brand)) {
      return matchVendor(index, vendor, number, version);
    }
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
    .replace(ARCH_LOCALE_GROUP, ' ')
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
      const joined = /^(?<name>\.?[a-z]{2,})(?<rest>\d.*)$/i.exec(piece)?.groups;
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
 * Whether `text` names a component whose support lifecycle follows another product rather than the
 * matched one: `Microsoft Visual Studio 2010 Tools for Office Runtime` follows Microsoft Office.
 */
function findSeparateLifecycle(product: Product, text: string): SeparateLifecycle | undefined {
  const entries = SEPARATE_LIFECYCLE_COMPONENTS.get(product.name);
  if (!entries || text === '') return;
  const spoken = ` ${words(text).join(' ')} `;
  const hit = entries.find(([phrase]) => spoken.includes(` ${phrase} `));
  return hit ? { follows: hit[1] } : undefined;
}

/**
 * Whether a word after the version still makes it another product: `Windows 10 Mobile`, `HAProxy 2.8
 * Enterprise`. Words in front of the version are {@link isExplained}'s to judge.
 */
function isSeparateProduct(
  index: SnapshotIndex,
  product: Product,
  phrase: string,
  version: string,
): boolean {
  const text =
    version !== '' && findNamedProduct(index, product, words(version), 'start')
      ? phrase
      : joinText(phrase, version);
  if (text === '') return false;
  const separate = SEPARATE_PRODUCT_WORDS.get(product.name);
  // A distribution label can contain both Enterprise and Server. Leave any other occurrence intact.
  const editionText = /enterprise/i.test(text)
    ? fold(text)
        .replace(/\bred[ _-]?hat[ _-]enterprise[ _-]linux(?:[ _-]server)?\b/g, ' ')
        .replace(/\bsuse[ _-]linux[ _-]enterprise\b(?![ _-]edition\b)(?:[ _-]server\b)?/g, ' ')
        .replace(/\bsuse[ _-]enterprise[ _-]server\b/g, ' ')
        .replace(/\bbuild[ _-]enterprise[ _-]ready\b/g, ' ')
    : text;
  return words(editionText).some(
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
    (token) =>
      /\d/.test(token) ||
      MODEL_NOISE.has(token) ||
      product.terms.vocabulary.has(token) ||
      (product.category === 'device' && DEVICE_ATTRIBUTES.has(token)),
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
  return matchVendor(index, vendor, phrase, version);
}

function matchVendor(
  index: SnapshotIndex,
  { products: vendor, tag }: Vendor,
  phrase: string,
  version: string,
): ProductHit {
  const withVersion =
    joinText(phrase, version) === ''
      ? []
      : readCycles(index, vendor, phrase, version)
          .filter(({ hit }) => findsCycle(hit))
          .map(({ product }) => product);
  const isSmall = vendor.length <= MAX_VENDOR_PRODUCTS;
  const products = withVersion.length === 0 && isSmall ? vendor : withVersion;
  if (products.length === 0) {
    return { kind: 'none', closest: [], vendor: { tag, count: vendor.length } };
  }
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
