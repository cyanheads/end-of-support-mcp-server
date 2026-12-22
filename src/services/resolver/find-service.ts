/**
 * @fileoverview Finds the managed service that runs the software a text names. `PostgreSQL 14 on RDS`
 * is a release of Amazon RDS, whose dates are not those of the PostgreSQL project. A text that says
 * anything else of the service, such as `backup from RDS`, is about neither for certain.
 * @module services/resolver/find-service
 */

import type { Product, SnapshotIndex } from '@/services/snapshot/snapshot-types.js';
import { findProduct } from './find-product.js';
import { compact, contract, fold, joinText, looksLikeVersion, words } from './normalize.js';
import { readCycle } from './read-cycle.js';
import {
  EDITION_WORDS,
  FLOATING_WORDS,
  JAVA_TAG,
  JAVA_WORDS,
  QUALIFIERS,
} from './resolver-tables.js';
import type { InputForm, ProductHit } from './resolver-types.js';
import {
  isRunBy,
  JAVA_SOFTWARE,
  type ManagedService,
  RUNTIME_LANGUAGES,
  SERVICE_BUILDS,
  SERVICE_NAMES,
  SERVICE_PRODUCTS,
} from './service-tables.js';

const TEXT: InputForm = { kind: 'text' };

/** Longest service name, as in `Amazon Managed Streaming for Apache Kafka`. */
const MAX_NAME_WORDS = 6;

/** A miss names at most this many products. */
const MAX_CLOSEST = 3;

const PROVIDERS = [
  ...['alibaba', 'amazon', 'aws', 'azure', 'cloud', 'gcp', 'google', 'microsoft'],
] as const;

/** Words that tie a service to the software, or say who provides it, and mean nothing without it. */
const LINK_WORDS: ReadonlySet<string> = new Set([
  ...['a', 'an', 'our', 'the'],
  ...['at', 'by', 'for', 'in', 'inside', 'on', 'under', 'via', 'within'],
  ...['deployed', 'hosted', 'managed', 'provided', 'running', 'runs'],
  ...['app', 'cluster', 'clusters', 'database', 'databases', 'db', 'engine', 'function'],
  ...['functions', 'instance', 'instances', 'prod', 'production', 'runtime', 'service'],
  ...PROVIDERS,
]);

/** Words that lead from a service to its software. In front of the service they say it is elsewhere. */
const LINKS_AFTER_SERVICE: ReadonlySet<string> = new Set(['from', 'using', 'with']);

/** An instance class, a region, a deployment, or an architecture. */
const DETAIL =
  /^(?:(?:[a-z]+\.)?[a-z]\d[a-z]*\.(?:nano|micro|small|medium|large|\d*xlarge|metal)(?:\.search)?|[a-z]{2}(?:-gov)?-[a-z]+-?\d[a-z]?|(?:multi|single)-az|arm64|aarch64|amd64|x86_64)$/;

/** Signs that put the two side by side or lead from one to the other. */
const OTHER_SIGN = /[&→⇒≠]|[-=]>|!=/;

/** One field of the caller. */
export interface ServiceField {
  /** The operating system the field names. */
  readonly host?: Product | undefined;
  /** The field without that system and what follows it. */
  readonly text: string;
  /** The whole field, since a service can be named after that system. */
  readonly whole: string;
}

/**
 * Finds the service's own product for software that one of the fields says a service runs. A service
 * whose release of that software the catalog lacks, and one that the text only mentions, is a miss,
 * never the project's release. Returns undefined when no service is named, or only one that has
 * nothing to do with the software.
 */
export function findManaged(
  index: SnapshotIndex,
  product: ServiceField,
  version: ServiceField,
): ProductHit | undefined {
  const all = joinText(product.whole, version.whole);
  // The client's own version says nothing about the cluster it is used with.
  const isClient =
    /\bkubectl\b|\bclient ?version\b/i.test(all) && !/\bserver ?version\b/i.test(all);
  const printed = findBuild(all);
  const build = isClient ? undefined : printed;
  const inProduct = locateServices(index, product.whole);
  const inVersion = locateServices(index, version.whole);
  const services = new Set([...inProduct, ...inVersion].map(({ service }) => service));
  if (build) services.add(build.service);
  if (services.size === 0) return;

  const [first] = inProduct;
  const own = first?.start === 0 ? first.product : undefined;
  // `EKS` with a version is a release of EKS already, unless another service built that version.
  if (own && (!build || SERVICE_PRODUCTS.get(own.product.name) === build.service)) {
    const phrase = product.text.slice(own.end).trim();
    if (namesRelease(own.product, phrase) && namesRelease(own.product, version.text)) {
      return { kind: 'product', product: own.product, phrase, version: version.text, source: TEXT };
    }
  }

  const fallback = printed?.software ?? (/\bkubectl\b/i.test(all) ? 'kubernetes' : undefined);
  const found = findSoftware(index, {
    product: withoutServices(product.text, inProduct),
    // `kubectl version` prints the client in front of the cluster, whose build says which is which.
    version: build && version.text !== '' ? build.text : withoutServices(version.text, inVersion),
    isOwnRelease: own !== undefined,
    fallback: { software: fallback, version: build?.text ?? '' },
  });
  const software = found && nameSoftware(found);
  if (!found || !software) return nameServices(index, product.text, version.text, services);
  const running = [...services].filter((service) => isRunBy(service, software.product));
  if (running.length === 0) return;

  const targets = running.map((service) => service.products.get(software.name));
  const [target, ...otherTargets] = new Set(targets);
  const service = otherTargets.length === 0 && target ? index.byName.get(target) : undefined;
  // `amazon-rds-postgresql` with `MySQL 8.0` contradicts itself, which its own rules can tell.
  const isContradiction = own && !own.isGeneric && own.product !== service;
  if (isContradiction && otherTargets.length === 0 && !isClient) return;
  // `aws-lambda` with `java` alone is every runtime of that language.
  const hasVersion = /\d/.test(joinText(found.phrase, found.version));
  if (own?.product.name === 'aws-lambda' && !hasVersion) return;
  const named = targets.flatMap((name) => index.byName.get(name ?? '') ?? []);
  const known = named.length > 0 ? named : listProducts(index, running);

  const isOtherService = [...inProduct, ...inVersion].some(
    (located) =>
      !running.includes(located.service) ||
      (located.product && !located.product.isGeneric && located.product.product !== service),
  );
  const isMentioned =
    isClient ||
    (otherTargets.length === 0 &&
      first?.start !== 0 &&
      (isOtherService || saysMore(found, known, [product, inProduct], [version, inVersion])));
  if (isMentioned) return toMiss([...listSoftware(found, running), ...known]);
  if (service) return toServiceHit(index, service, software.name, found, all);
  return toMiss(known.length > 0 ? known : [software.product]);
}

function toMiss(closest: readonly Product[]): ProductHit {
  return { kind: 'none', closest: [...new Set(closest)].slice(0, MAX_CLOSEST) };
}

/**
 * Reads the text as if no service were in it. A miss names the service's product for each software it
 * is close to, or all products of the service when it is close to none.
 */
function nameServices(
  index: SnapshotIndex,
  text: string,
  version: string,
  services: ReadonlySet<ManagedService>,
): ProductHit {
  const hit = findProduct(index, text, version);
  if (hit.kind !== 'none') return hit;
  const own = hit.closest.flatMap(({ name }) =>
    [...services].flatMap(({ products }) => index.byName.get(products.get(name) ?? '') ?? []),
  );
  const closest = [...own, ...hit.closest];
  return toMiss(closest.length > 0 ? closest : listProducts(index, services));
}

function listProducts(index: SnapshotIndex, services: Iterable<ManagedService>): Product[] {
  const names = new Set([...services].flatMap(({ products }) => [...products.values()]));
  return [...names].flatMap((name) => index.byName.get(name) ?? []);
}

/** The software to name in a miss. Of the Java distributions it is the one the service runs. */
function listSoftware(found: FoundProduct, running: readonly ManagedService[]): Product[] {
  if (found.kind === 'product') return [found.product];
  const run = found.products.filter(({ name }) =>
    running.some(({ products }) => products.has(name)),
  );
  return (run.length > 0 ? run : found.products).slice(0, 1);
}

/** Whether nothing or exactly the name of a cycle is left behind a service's own name. */
function namesRelease(product: Product, rest: string): boolean {
  const key = compact(contract(rest));
  return key === '' || product.cycles.some(({ keys }) => keys.name === key || keys.label === key);
}

/* ---------- the software ---------- */

type FoundProduct = Exclude<ProductHit, { kind: 'none' }>;

/** The software the fields name without the services in them. */
function findSoftware(
  index: SnapshotIndex,
  fields: {
    /** What a build or a client is a version of, when no field names the software. */
    readonly fallback: { readonly software: string | undefined; readonly version: string };
    /** Whether the text begins with a product of the service, whose version a leading number is. */
    readonly isOwnRelease: boolean;
    readonly product: string;
    readonly version: string;
  },
): FoundProduct | undefined {
  const { fallback, isOwnRelease, product, version } = fields;
  const hit =
    product === '' ? findProduct(index, version, '') : findProduct(index, product, version);
  if (hit.kind !== 'none') return hit;

  // `EKS 1.30 running kubernetes 1.29`: the service has a version, and the software another.
  const beside = isOwnRelease ? /^v?\d[^\s,;]*/i.exec(product)?.[0] : undefined;
  if (beside) {
    const rest = joinText(withoutLinks(product.slice(beside.length)), version);
    const behind = findProduct(index, rest, '');
    if (behind.kind === 'product' && /\d/.test(behind.phrase)) {
      return { ...behind, phrase: beside, version: behind.phrase };
    }
  }
  const software = index.byName.get(fallback.software ?? '');
  return (
    software && {
      kind: 'product',
      phrase: fallback.version,
      product: software,
      source: TEXT,
      version: '',
    }
  );
}

/** The software by the name the tables use. Java stays open between its distributions. */
function nameSoftware(hit: FoundProduct): { name: string; product: Product } | undefined {
  if (hit.kind === 'product') return { name: hit.product.name, product: hit.product };
  const [first] = hit.products;
  const isJava = hit.products.every(({ tags }) => tags.includes(JAVA_TAG));
  return first && isJava ? { name: JAVA_SOFTWARE, product: first } : undefined;
}

type LocatedField = readonly [field: ServiceField, located: readonly LocatedService[]];

/**
 * Whether the text says more of the software and the service than that one runs the other: `no longer
 * on RDS`, `lambda expressions`. Text behind the software counts up to the field with the service. The
 * words of the software and of the service's own `releases` say nothing more.
 */
function saysMore(
  found: FoundProduct,
  releases: readonly Product[],
  inProduct: LocatedField,
  inVersion: LocatedField,
): boolean {
  const software = found.kind === 'product' ? [found.product] : found.products;
  const own = [...software, ...releases];
  const isNamedLast = inVersion[1].length > 0;
  const fields = isNamedLast ? [inProduct, inVersion] : inProduct[1].length > 0 ? [inProduct] : [];
  if (fields.length === 0) return false;
  if (fields.some(([{ whole }]) => OTHER_SIGN.test(whole))) return true;
  const beside = isNamedLast ? joinText(found.phrase, found.version) : found.phrase;
  if (!isExplained(beside, own)) return true;
  // The service can stand behind the system of its nodes: `on Amazon Linux 2 EKS`.
  return fields.some(([{ host, text, whole }, located]) => {
    if (!located.some(({ start }) => start >= text.length)) return false;
    const system = withoutServices(whole, located).slice(withoutServices(text, located).length);
    return !isExplained(system, host ? [...own, host] : own);
  });
}

/** Whether every word is a version, a detail of the install, or a word the products are named with. */
function isExplained(text: string, products: readonly Product[]): boolean {
  const isKnown = (word: string) =>
    looksLikeVersion(word) ||
    LINK_WORDS.has(word) ||
    QUALIFIERS.has(word) ||
    FLOATING_WORDS.has(word) ||
    JAVA_WORDS.has(word) ||
    products.some(
      ({ name, terms }) =>
        terms.nameWords.has(word) ||
        terms.vocabulary.has(word) ||
        EDITION_WORDS.get(name)?.has(word) === true,
    );
  return fold(text)
    .split(/[\s(),;:="'[\]@/]+/)
    .every((token) => isKnown(token) || words(token).every(isKnown));
}

/* ---------- the answer ---------- */

/**
 * A hit on the service's product. Lambda names its releases after the language as well: `python3.9`,
 * joined only when the text has it joined, since `java 8` is three runtimes and `java8` is one.
 */
function toServiceHit(
  index: SnapshotIndex,
  product: Product,
  software: string,
  found: FoundProduct,
  all: string,
): ProductHit {
  const language = product.name === 'aws-lambda' ? RUNTIME_LANGUAGES.get(software) : undefined;
  const toVersion = (text: string) => {
    if (!language) return text;
    if (!/\d/.test(text)) return '';
    const isJoined = all.toLowerCase().includes(`${language}${text}`.toLowerCase());
    return isJoined ? `${language}${text}` : `${language} ${text}`;
  };
  const source = found.kind === 'product' ? found.source : TEXT;

  // `kubernetes 1.29 on EKS 1.30`: read in fields of their own, the two leave the answer open.
  const [first = '', ...others] = joinText(found.phrase, found.version)
    .split(/[\s(),;]+/)
    .filter((word) => /^v?\d+(?:\.\d+)*$/i.test(word));
  const other = others.find(
    (word) => readCycle(index, product, toVersion(first), toVersion(word)).kind !== 'matched',
  );
  const texts = other
    ? { phrase: toVersion(first), version: toVersion(other) }
    : { phrase: toVersion(found.phrase), version: toVersion(found.version) };
  return { kind: 'product', product, source, ...texts };
}

/* ---------- services in a text ---------- */

interface ServiceBuild {
  readonly service: ManagedService;
  readonly software?: string;
  /** The version alone: `v1.29.3-eks-adc7111`. */
  readonly text: string;
}

/** Finds a version in the form only a service prints. */
function findBuild(text: string): ServiceBuild | undefined {
  for (const { pattern, service: name, software } of SERVICE_BUILDS) {
    const match = pattern.exec(text);
    const service = SERVICE_NAMES.get(name);
    if (match && service) return { service, text: match[0], ...(software && { software }) };
  }
  return;
}

/** The source's product that a service's name is a name of. */
interface NamedProduct {
  /** Whether the name is that of the whole service, as `Amazon OpenSearch Service` is. */
  readonly isGeneric: boolean;
  readonly product: Product;
}

interface LocatedService {
  readonly end: number;
  readonly product?: NamedProduct & { readonly end: number };
  readonly service: ManagedService;
  readonly start: number;
}

/**
 * Finds the services in a text, the longest name first, each with the words that lead to it. A name is
 * whole words, never part of one: `rds-replica-3` is a machine.
 */
function locateServices(index: SnapshotIndex, text: string): LocatedService[] {
  const tokens = [...text.matchAll(/[^\s(),;:="'[\]@]+/g)].map(({ 0: word, index: start }) => ({
    start,
    end: start + word.length,
    key: compact(word),
  }));
  const keyAt = (at: number) => tokens[at]?.key ?? '';
  const found: LocatedService[] = [];
  let free = 0;
  for (let first = 0; first < tokens.length; first++) {
    for (let count = Math.min(MAX_NAME_WORDS, tokens.length - first); count > 0; count--) {
      const name = tokens.slice(first, first + count);
      const named = findService(
        index,
        name.map(({ key }) => key),
      );
      const nameEnd = name.at(-1)?.end;
      if (!named || nameEnd === undefined) continue;
      let from = first;
      let to = first + count - 1;
      while (from > free && LINK_WORDS.has(keyAt(from - 1))) from--;
      while (LINK_WORDS.has(keyAt(to + 1)) || LINKS_AFTER_SERVICE.has(keyAt(to + 1))) to++;
      const { product, service } = named;
      found.push({
        service,
        start: tokens[from]?.start ?? 0,
        end: tokens[to]?.end ?? text.length,
        ...(product && { product: { ...product, end: nameEnd } }),
      });
      first = to;
      free = to + 1;
      break;
    }
  }
  return found;
}

function findService(
  index: SnapshotIndex,
  name: readonly string[],
): { product?: NamedProduct; service: ManagedService } | undefined {
  const key = name.join('');
  const [product, ...others] = index.names.get(key) ?? [];
  const own = product && others.length === 0 ? SERVICE_PRODUCTS.get(product.name) : undefined;
  if (product && own) {
    const isProvided = PROVIDERS.some((provider) => provider === name[0]);
    const isGeneric = SERVICE_NAMES.has(isProvided ? name.slice(1).join('') : key);
    return { product: { isGeneric, product }, service: own };
  }
  const service = SERVICE_NAMES.get(key);
  return service && { service };
}

/** The text without its services and install details. It may be cut shorter than the one they are from. */
function withoutServices(text: string, located: readonly LocatedService[]): string {
  let left = '';
  let from = 0;
  for (const { end, start } of located) {
    left += `${text.slice(from, start)} `;
    from = end;
  }
  return (left + text.slice(from))
    .replace(/[^\s(),;]+/g, (token) => (DETAIL.test(token.toLowerCase()) ? '' : token))
    .replace(/\([ ,;]*\)/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** The text without the link words and punctuation in front. */
function withoutLinks(text: string): string {
  const [, ...tokens] = ` ${text}`.split(/[\s(),;]+/);
  const start = tokens.findIndex((token) => token !== '' && !LINK_WORDS.has(compact(token)));
  return start < 0 ? '' : tokens.slice(start).join(' ');
}
