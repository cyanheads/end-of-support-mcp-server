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
  compact,
  contract,
  modelTokens,
  numericParts,
  words,
} from '@/services/resolver/normalize.js';
import {
  CYCLE_PREFIXES,
  GENERIC_NAMES,
  JAVA_GROUP_NAMES,
  JAVA_TAG,
  NAMED_PURL_TYPES,
  PRODUCT_ALIASES,
  PRODUCT_GROUPS,
  PURL_PACKAGES,
  VENDOR_SPELLINGS,
} from '@/services/resolver/resolver-tables.js';
import type { Cycle, CycleKeys, Milestone, Product, SnapshotIndex } from './snapshot-types.js';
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

  return {
    generatedAt: input.generatedAt,
    products,
    byName,
    names: byKey,
    vendors: indexVendors(products, vendorTags),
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
  return {
    name: compact(name),
    label: compact(contract(label)),
    baseLabel: compact(contract(baseLabel(label))),
    aliases: listAliases(product, release),
    numbers: number?.[1] === undefined ? null : numericParts(number[1]),
    suffix: number?.[2] === undefined ? [] : splitWords(number[2]),
    words: new Set(splitWords(contract(`${name} ${label} ${codename ?? ''}`))),
    nameTokens: modelTokens(name),
    labelTokens: modelTokens(label),
  };
}

/** AI models list their other API names, comma separated, in a custom column. */
function listAliases(product: UpstreamProduct, release: UpstreamRelease): string[] {
  if (!product.tags.includes('llm')) return [];
  return (release.custom?.aliases ?? '')
    .split(',')
    .map(compact)
    .filter((alias) => alias !== '');
}

function splitWords(text: string): string[] {
  return words(text.replace(/[-_]/g, ' '));
}

/* ---------- products ---------- */

function toProduct(
  source: UpstreamProduct,
  vendorTags: ReadonlySet<string>,
  names: readonly string[],
): Product {
  const cycles = source.releases.map((release) => toCycle(source, release));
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
    hasModels: source.category === 'device' || source.tags.includes('llm'),
    terms: {
      names: names.map(compact).toSorted((a, b) => b.length - a.length),
      nameWords: new Set(names.flatMap(words)),
      family: findFamilyWords(source, cycles, vendorTags),
      vocabulary: new Set(cycles.flatMap((cycle) => [...cycle.keys.words])),
      namesYears: cycles.some((cycle) => cycle.keys.nameTokens.some(isYear)),
    },
  };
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

function indexVendors(products: readonly Product[], vendorTags: ReadonlySet<string>): MutableIndex {
  const vendors: MutableIndex = new Map();
  for (const product of products) {
    for (const tag of product.tags) {
      if (!vendorTags.has(tag)) continue;
      for (const vendor of vendorSpellings(tag)) addTo(vendors, compact(vendor), product);
    }
  }
  return vendors;
}

function indexIdentifiers(
  products: readonly Product[],
  byName: ReadonlyMap<string, Product>,
): Pick<SnapshotIndex, 'cpe' | 'image' | 'packages' | 'purl'> {
  const cpe: MutableIndex = new Map();
  const image: MutableIndex = new Map();
  const packages: MutableIndex = new Map();
  const purl: MutableIndex = new Map();

  for (const product of products) {
    for (const { id, type } of product.identifiers) {
      if (type === 'cpe') addTo(cpe, cpeKey(parseCpe(id)), product);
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
    for (const id of listed) if (!purl.has(id)) purl.set(id, [product]);
  }
  return { cpe, image, packages, purl };
}

function addTo(index: MutableIndex, key: string, product: Product): void {
  const listed = index.get(key);
  if (!listed) index.set(key, [product]);
  else if (!listed.includes(product)) listed.push(product);
}

function pickProducts(byName: ReadonlyMap<string, Product>, names: readonly string[]): Product[] {
  return names.flatMap((name) => byName.get(name) ?? []);
}
