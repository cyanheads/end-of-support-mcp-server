/**
 * @fileoverview Builds the in-memory catalog from validated upstream products: search keys for every
 * cycle and product, and the indexes the product rules look names and identifiers up in.
 * @module services/snapshot/snapshot-index
 */

import {
  cpeKey,
  isPurl,
  ociImagePath,
  parseCpe,
  parsePurl,
} from '@/services/resolver/identifiers.js';
import {
  baseLabel,
  codenameWords,
  compact,
  contract,
  fold,
  isDottedNumber,
  joinedRuns,
  modelTokens,
  nameWords,
  numericParts,
  withEachLetterLeftOut,
  words,
} from '@/services/resolver/normalize.js';
import {
  CYCLE_ALIASES,
  CYCLE_PREFIXES,
  GENERIC_NAMES,
  JAVA_GROUP_NAMES,
  JAVA_TAG,
  NAMED_PURL_TYPES,
  PRODUCT_ALIASES,
  PRODUCT_GROUPS,
  PROGRAM_ALIASES,
  PURL_PACKAGES,
  VENDOR_SPELLINGS,
  YEAR_NAMES,
} from '@/services/resolver/resolver-tables.js';
import { SERVICE_NAMES } from '@/services/resolver/service-tables.js';
import type {
  Codename,
  Cycle,
  CycleKeys,
  Milestone,
  Product,
  SnapshotIndex,
  Vendor,
} from './snapshot-types.js';
import type { UpstreamProduct, UpstreamRelease } from './upstream-schema.js';

/** A product with fewer cycles has too few names to tell a family word from a model word. */
const MIN_CYCLES_FOR_FAMILY_WORDS = 4;

type MutableIndex = Map<string, Product[]>;

/** Builds the catalog and its indexes. Pure: the same input always gives an equal index. */
export function buildSnapshotIndex(input: {
  readonly generatedAt: string;
  readonly products: readonly UpstreamProduct[];
}): SnapshotIndex {
  const vendorTags = findVendorTags(input.products);
  const names = collectNames(input.products, vendorTags);
  const products = input.products.map((source) =>
    toProduct(source, vendorTags, names.byProduct.get(source.name) ?? []),
  );
  const byName = new Map(products.map((product) => [product.name, product]));

  const byKey: MutableIndex = new Map();
  for (const [key, owners] of names.owners) {
    byKey.set(key, pickProducts(byName, owners));
  }
  const byTag = indexTags(products, vendorTags);

  return {
    generatedAt: input.generatedAt,
    products,
    byName,
    byTag,
    longestName: longestOf(byTag.keys()) + longestOf(byKey.keys()),
    names: byKey,
    nameStarts: listStarts([
      ...byKey.keys(),
      ...SERVICE_NAMES.keys(),
      ...[...YEAR_NAMES.keys()].map(compact),
    ]),
    misspellings: indexMisspellings(byKey.keys()),
    codenameOwners: indexCodenames(products),
    vendors: indexVendors(byTag, vendorTags),
    ...indexIdentifiers(products, byName),
  };
}

/* ---------- cycles ---------- */

function toCycle(product: UpstreamProduct, release: UpstreamRelease): Cycle {
  const eoas = milestone(release.isEoas, release.eoasFrom);
  const eoes = milestone(release.isEoes, release.eoesFrom);
  const discontinued = milestone(release.isDiscontinued, release.discontinuedFrom);
  return {
    name: release.name,
    label: release.label,
    codename: release.codename,
    releaseDate: release.releaseDate,
    isLts: release.isLts,
    ltsFrom: release.ltsFrom,
    eol: { reached: release.isEol, date: release.eolFrom },
    ...(eoas && { eoas }),
    ...(eoes && { eoes }),
    ...(discontinued && { discontinued }),
    latest: release.latest?.name ? release.latest : null,
    custom: release.custom,
    keys: toCycleKeys(product, release),
  };
}

/** Undefined when the source has no such column for the product. */
function milestone(
  reached: boolean | null | undefined,
  date: string | null | undefined,
): Milestone | undefined {
  return reached === undefined ? undefined : { reached, date: date ?? null };
}

function toCycleKeys(product: UpstreamProduct, release: UpstreamRelease): CycleKeys {
  const { codename, label, name } = release;
  const prefix = CYCLE_PREFIXES.get(product.name) ?? '';
  const number = /^(\d+(?:\.\d+)*)(?:$|[-_](.+)$)/.exec(
    name.startsWith(prefix) ? name.slice(prefix.length) : name,
  );
  const software = /\([\p{L} ]+ (\d+(?:\.\d+)+)\)$/u.exec(label)?.[1];
  const ownWords = new Set(nameWords(contract(`${name} ${label} ${codename ?? ''}`)));
  return {
    name: compact(name),
    label: compact(contract(label)),
    baseLabel: compact(contract(baseLabel(label))),
    aliases: listAliases(product, release),
    numbers: number?.[1] === undefined ? null : numericParts(number[1]),
    suffix: number?.[2] === undefined ? [] : nameWords(number[2]),
    words: ownWords,
    wordNumbers: [...ownWords].filter(isDottedNumber).map(numericParts),
    nameTokens: modelTokens(name),
    labelTokens: modelTokens(label),
    nameWords: nameWords(name),
    labelWords: words(contract(label)),
    softwareNumbers: software === undefined ? null : numericParts(software),
    years: listYears(release),
  };
}

/** The first word of the label and of the name, when a year. `2004-sac` is no year but version 2004. */
function listYears({ label, name }: UpstreamRelease): string[] {
  if (/-s?ac$/.test(name)) return [];
  return [words(label), words(name.replace(/-/g, ' '))].flatMap(([first]) =>
    first !== undefined && isYear(first) ? [first] : [],
  );
}

/** AI models list their other API names, comma separated, in a custom column. */
function listAliases(product: UpstreamProduct, release: UpstreamRelease): string[] {
  if (!product.tags.includes('llm')) return [];
  return (release.custom?.aliases ?? '')
    .split(',')
    .map(compact)
    .filter((alias) => alias !== '');
}

/* ---------- products ---------- */

function toProduct(
  source: UpstreamProduct,
  vendorTags: ReadonlySet<string>,
  names: readonly string[],
): Product {
  const cycles = source.releases.map((release) => toCycle(source, release));
  const hasModels = source.category === 'device' || source.tags.includes('llm');
  return {
    name: source.name,
    label: source.label,
    aliases: source.aliases,
    category: source.category,
    tags: source.tags,
    versionCommand: source.versionCommand,
    identifiers: source.identifiers,
    labels: source.labels,
    links: source.links,
    cycles,
    hasModels,
    terms: {
      codenames: listCodenames(source.name, cycles),
      modelRuns: hasModels ? indexModelRuns(cycles) : new Map(),
      names: names.map(compact).toSorted((a, b) => b.length - a.length),
      nameWords: new Set(names.flatMap(words)),
      ...listPackages(source),
      family: findFamilyWords(source, cycles, vendorTags),
      vocabulary: new Set(cycles.flatMap((cycle) => [...cycle.keys.words])),
      namesYears: cycles.some((cycle) => cycle.keys.nameTokens.some(isYear)),
    },
  };
}

/** Exact distribution names for dependency trees, normalized just like the purl index. */
function listPackages(source: UpstreamProduct) {
  const npm = new Set<string>();
  const pypi = new Set<string>();
  const add = (id: string) => {
    if (!isPurl(id)) return;
    const { type, path } = parsePurl(id);
    if (!path) return;
    if (type === 'npm') npm.add(path);
    if (type === 'pypi') pypi.add(path);
  };
  for (const { id, type } of source.identifiers) {
    if (type === 'purl') add(id);
  }
  for (const id of PURL_PACKAGES.get(source.name) ?? []) add(id);
  return { npmPackages: [...npm], pypiPackages: [...pypi] };
}

/** The codenames of each cycle, behind the server's own short names for it. */
function listCodenames(product: string, cycles: readonly Cycle[]): Codename[] {
  const aliases = [...(CYCLE_ALIASES.get(product) ?? [])];
  return cycles
    .flatMap((cycle) => {
      const names = aliases.filter(([, name]) => name === cycle.name).map(([alias]) => alias);
      if (cycle.codename) names.push(cycle.codename);
      return names.map((name) => ({ cycle, words: codenameWords(fold(name)) }));
    })
    .filter((codename) => codename.words.length > 0);
}

function indexModelRuns(cycles: readonly Cycle[]): Map<string, Cycle[]> {
  const byRun = new Map<string, Cycle[]>();
  for (const cycle of cycles) {
    for (const tokens of [cycle.keys.nameTokens, cycle.keys.labelTokens]) {
      for (const start of tokens.keys()) {
        for (const run of joinedRuns(tokens, start, tokens.length)) addTo(byRun, run, cycle);
      }
    }
  }
  return byRun;
}

/**
 * Words that name the brand instead of a model: the product's own names, its vendor, and any word in
 * over half of its cycle names (`galaxy`, `gpt`).
 */
function findFamilyWords(
  source: UpstreamProduct,
  cycles: readonly Cycle[],
  vendorTags: ReadonlySet<string>,
): Set<string> {
  const family = new Set(
    [source.name, source.label, ...source.aliases].flatMap((name) => modelTokens(name)),
  );
  for (const tag of source.tags) {
    if (source.category === 'device' && vendorTags.has(tag)) family.add(tag);
  }
  if (cycles.length < MIN_CYCLES_FOR_FAMILY_WORDS) return family;

  const counts = new Map<string, number>();
  for (const cycle of cycles) {
    for (const token of new Set(cycle.keys.nameTokens)) {
      counts.set(token, (counts.get(token) ?? 0) + 1);
    }
  }
  for (const [token, count] of counts) {
    if (count * 2 > cycles.length && /^[a-z]+$/.test(token)) family.add(token);
  }
  return family;
}

function isYear(token: string): boolean {
  return /^20\d\d$/.test(token);
}

/* ---------- names ---------- */

interface CollectedNames {
  /** Every spelling that belongs to one product. */
  readonly byProduct: ReadonlyMap<string, readonly string[]>;
  /** Compact key to product names. */
  readonly owners: ReadonlyMap<string, readonly string[]>;
}

/**
 * Collects the spellings of every product in order of authority: the source's own names, labels
 * without their vendor, then the server's aliases. A later one never displaces an earlier one.
 * Group names come last and replace what is there, so `jdk` is every Java distribution even though
 * one label without its vendor reads the same.
 */
function collectNames(
  products: readonly UpstreamProduct[],
  vendorTags: ReadonlySet<string>,
): CollectedNames {
  const owners = new Map<string, string[]>();
  const byProduct = new Map<string, string[]>(products.map(({ name }) => [name, []]));
  const add = (spelling: string, product: string) => {
    const key = compact(spelling);
    const listed = owners.get(key);
    if (!listed) owners.set(key, [product]);
    else if (!listed.includes(product)) listed.push(product);
    byProduct.get(product)?.push(spelling);
  };

  for (const product of products) {
    for (const spelling of [product.name, product.label, ...product.aliases]) {
      add(spelling, product.name);
    }
  }
  for (const product of products) {
    const short = labelWithoutVendor(product, vendorTags);
    if (short && !GENERIC_NAMES.has(short) && !owners.has(compact(short))) add(short, product.name);
  }
  for (const [product, aliases] of PRODUCT_ALIASES) {
    if (!byProduct.has(product)) continue;
    for (const alias of aliases) if (!owners.has(compact(alias))) add(alias, product);
  }
  for (const [product, aliases] of PROGRAM_ALIASES) {
    if (!byProduct.has(product)) continue;
    for (const alias of aliases) {
      const key = compact(alias);
      if (!owners.has(key)) owners.set(key, [product]);
    }
  }

  const java = products.filter((product) => product.tags.includes(JAVA_TAG)).map((p) => p.name);
  const groups = [...PRODUCT_GROUPS, ...JAVA_GROUP_NAMES.map((name) => [name, java] as const)];
  for (const [group, members] of groups) {
    const key = compact(group);
    for (const owner of owners.get(key) ?? []) {
      const kept = byProduct.get(owner)?.filter((spelling) => compact(spelling) !== key) ?? [];
      byProduct.set(owner, kept);
    }
    const known = members.filter((member) => byProduct.has(member));
    if (known.length > 0) owners.set(key, known);
  }
  return { byProduct, owners };
}

/** Tags that name a vendor: those that begin the label of a product carrying them. */
function findVendorTags(products: readonly UpstreamProduct[]): Set<string> {
  const vendorTags = new Set<string>();
  for (const product of products) {
    for (const tag of product.tags) {
      if (vendorSpellings(tag).some((vendor) => wordsAfter(product.label, vendor) !== undefined)) {
        vendorTags.add(tag);
      }
    }
  }
  return vendorTags;
}

function labelWithoutVendor(
  product: UpstreamProduct,
  vendorTags: ReadonlySet<string>,
): string | undefined {
  for (const tag of product.tags) {
    if (!vendorTags.has(tag)) continue;
    for (const vendor of vendorSpellings(tag)) {
      const rest = wordsAfter(product.label, vendor);
      if (rest) return rest;
    }
  }
  return;
}

function vendorSpellings(tag: string): readonly string[] {
  return VENDOR_SPELLINGS.get(tag) ?? [tag.replace(/-/g, ' ')];
}

/** The words of a label after a leading vendor, or undefined when it does not start with one. */
function wordsAfter(label: string, vendor: string): string | undefined {
  const labelWords = words(label);
  const vendorWords = vendor.split(' ');
  const leads = vendorWords.every((word, i) => labelWords[i] === word);
  return leads && labelWords.length > vendorWords.length
    ? labelWords.slice(vendorWords.length).join(' ')
    : undefined;
}

/* ---------- indexes ---------- */

function indexVendors(byTag: MutableIndex, vendorTags: ReadonlySet<string>): Map<string, Vendor> {
  const vendors = new Map<string, Vendor>();
  for (const tag of vendorTags) {
    const products = byTag.get(compact(tag));
    if (!products) continue;
    const vendor = { products, tag };
    for (const spelling of vendorSpellings(tag)) vendors.set(compact(spelling), vendor);
  }
  return vendors;
}

function indexTags(products: readonly Product[], vendorTags: ReadonlySet<string>): MutableIndex {
  const byTag: MutableIndex = new Map();
  for (const product of products) {
    for (const tag of product.tags) {
      const spellings = vendorTags.has(tag) ? [tag, ...vendorSpellings(tag)] : [tag];
      for (const spelling of spellings) addTo(byTag, compact(spelling), product);
    }
  }
  return byTag;
}

/** Every beginning of every key, the empty one and the whole key included. */
function listStarts(keys: readonly string[]): Set<string> {
  return new Set(
    keys.flatMap((key) => Array.from({ length: key.length + 1 }, (_, end) => key.slice(0, end))),
  );
}

function indexMisspellings(names: Iterable<string>): Map<string, string[]> {
  const bySpelling = new Map<string, string[]>();
  for (const name of names) {
    for (const spelling of withEachLetterLeftOut(name)) addTo(bySpelling, spelling, name);
  }
  return bySpelling;
}

/** A shorter word is too common to stand for the codename it begins. */
const MIN_CODENAME_WORD = 3;

function indexCodenames(products: readonly Product[]): MutableIndex {
  const owners: MutableIndex = new Map();
  for (const product of products) {
    for (const { words: name } of product.terms.codenames) {
      const short = name.findIndex((word) => word.length < MIN_CODENAME_WORD);
      const said = short < 0 ? name : name.slice(0, short);
      for (const at of said.keys()) addTo(owners, said.slice(0, at + 1).join(' '), product);
    }
  }
  return owners;
}

function longestOf(keys: Iterable<string>): number {
  return Math.max(0, ...[...keys].map((key) => key.length));
}

function indexIdentifiers(
  products: readonly Product[],
  byName: ReadonlyMap<string, Product>,
): Pick<SnapshotIndex, 'cpe' | 'image' | 'packages' | 'purl' | 'repology'> {
  const cpe: MutableIndex = new Map();
  const image: MutableIndex = new Map();
  const packages: MutableIndex = new Map();
  const purl: MutableIndex = new Map();
  const repology: MutableIndex = new Map();

  for (const product of products) {
    for (const { id, type } of product.identifiers) {
      if (type === 'cpe') addTo(cpe, cpeKey(parseCpe(id)), product);
      if (type === 'repology' && id.includes(':')) addTo(repology, id.toLowerCase(), product);
      if (type !== 'purl' || !isPurl(id)) continue;
      const parsed = parsePurl(id);
      if (parsed.type === 'docker') addTo(image, parsed.path, product);
      else if (parsed.type === 'oci') addTo(image, ociImagePath(parsed), product);
      else addTo(purl, parsed.base, product);
      if (NAMED_PURL_TYPES.has(parsed.type)) addTo(packages, parsed.name, product);
    }
  }
  for (const [name, listed] of PURL_PACKAGES) {
    const product = byName.get(name);
    if (!product) continue;
    for (const { base } of listed.map(parsePurl)) if (!purl.has(base)) purl.set(base, [product]);
  }
  return { cpe, image, packages, purl, repology };
}

function addTo<T>(index: Map<string, T[]>, key: string, member: T): void {
  const listed = index.get(key);
  if (!listed) index.set(key, [member]);
  else if (!listed.includes(member)) listed.push(member);
}

function pickProducts(byName: ReadonlyMap<string, Product>, names: readonly string[]): Product[] {
  return names.flatMap((name) => byName.get(name) ?? []);
}
