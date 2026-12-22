/**
 * @fileoverview Finds the managed services a text names, and the versions only a service prints, and
 * takes them out of the text so that what is left can be read as the software.
 * @module services/resolver/locate-services
 */

import type { Product, SnapshotIndex } from '@/services/snapshot/snapshot-types.js';
import { nameKeysAt } from './name-keys.js';
import { compact, compactEach } from './normalize.js';
import {
  type ManagedService,
  SERVICE_BUILDS,
  SERVICE_NAMES,
  SERVICE_PRODUCTS,
} from './service-tables.js';

/** Longest service name, as in `Amazon Managed Streaming for Apache Kafka`. */
const MAX_NAME_WORDS = 6;

const PROVIDERS = [
  ...['alibaba', 'amazon', 'aws', 'azure', 'cloud', 'gcp', 'google', 'microsoft'],
] as const;

/** Words that tie a service to the software, or say who provides it, and mean nothing without it. */
export const LINK_WORDS: ReadonlySet<string> = new Set([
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

export interface ServiceBuild {
  readonly service: ManagedService;
  readonly software?: string;
  /** The version alone: `v1.29.3-eks-adc7111`. */
  readonly text: string;
}

/** Finds a version in the form only a service prints. */
export function findBuild(text: string): ServiceBuild | undefined {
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

export interface LocatedService {
  readonly end: number;
  readonly product?: NamedProduct & { readonly end: number };
  readonly service: ManagedService;
  readonly start: number;
}

/**
 * Finds the services in a text, the longest name first, each with the words that lead to it. A name is
 * whole words, never part of one: `rds-replica-3` is a machine.
 */
export function locateServices(index: SnapshotIndex, text: string): LocatedService[] {
  const matches = [...text.matchAll(/[^\s(),;:="'[\]@]+/g)];
  const wordKeys = compactEach(matches.map(([word]) => word));
  const tokens = matches.map(({ 0: word, index: start }, at) => ({
    start,
    end: start + word.length,
    key: wordKeys[at] ?? '',
  }));
  const keyAt = (at: number) => tokens[at]?.key ?? '';
  const found: LocatedService[] = [];
  let free = 0;
  for (let first = 0; first < tokens.length; first++) {
    const keys = nameKeysAt(index, (at) => tokens[at]?.key, first, MAX_NAME_WORDS);
    for (let count = keys.length; count > 0; count--) {
      const named = lookUpService(index, keys[count - 1] ?? '', keyAt(first));
      const nameEnd = tokens[first + count - 1]?.end;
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

/** The service a name stands for, given as its compact key and the first word of it. */
function lookUpService(
  index: SnapshotIndex,
  key: string,
  firstWord: string,
): { product?: NamedProduct; service: ManagedService } | undefined {
  const [product, ...others] = index.names.get(key) ?? [];
  const own = product && others.length === 0 ? SERVICE_PRODUCTS.get(product.name) : undefined;
  if (product && own) {
    const isProvided = PROVIDERS.some((provider) => provider === firstWord);
    const isGeneric = SERVICE_NAMES.has(isProvided ? key.slice(firstWord.length) : key);
    return { product: { isGeneric, product }, service: own };
  }
  const service = SERVICE_NAMES.get(key);
  return service && { service };
}

/** The text without its services and install details. It may be cut shorter than the one they are from. */
export function withoutServices(text: string, located: readonly LocatedService[]): string {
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
export function withoutLinks(text: string): string {
  const [, ...tokens] = ` ${text}`.split(/[\s(),;]+/);
  const start = tokens.findIndex((token) => token !== '' && !LINK_WORDS.has(compact(token)));
  return start < 0 ? '' : tokens.slice(start).join(' ');
}
