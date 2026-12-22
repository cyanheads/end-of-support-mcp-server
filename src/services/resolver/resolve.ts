/**
 * @fileoverview Resolves free text to a product and a release cycle. Pure: no clock, no I/O, and it
 * never throws. Every miss is a result that names what came closest.
 * @module services/resolver/resolve
 */

import type { Product, SnapshotIndex } from '@/services/snapshot/snapshot-types.js';
import { findsCycle } from './cycle-hit.js';
import { type HostSplit, splitHost } from './find-host.js';
import { findProduct } from './find-product.js';
import { isCpe, isPurl } from './identifiers.js';
import { joinText } from './normalize.js';
import { readCycle } from './read-cycle.js';
import { SEPARATE_MAC_EDITIONS } from './resolver-tables.js';
import type { HostSystem, ProductHit, Resolution } from './resolver-types.js';
import { readInstalled } from './version-token.js';

/**
 * Resolves a product text and an optional version text. `product` may hold everything: a name, a
 * device model, a whole phrase, a container image, a CPE, or a package URL. `version` may be a
 * version, codename, build, edition, or pasted command output.
 */
export function resolve(index: SnapshotIndex, product: string, version = ''): Resolution {
  const productText = tidy(product);
  const isIdentifier = isCpe(productText) || isPurl(productText);
  const named: HostSplit = isIdentifier ? { text: productText } : splitHost(index, productText);
  const sent = splitHost(index, tidy(version));

  const found = findProduct(index, named.text || productText, sent.text);
  const host = chooseHost(found, named, sent);
  const details = host ? { host } : {};

  if (found.kind === 'none') {
    return { outcome: 'product_not_found', closest: found.closest, ...details };
  }
  if (found.kind === 'products') return toCandidates(index, found, details);
  return toCycle(index, found, details);
}

/** Collapses whitespace, and drops the Scala version from a Kafka archive name. */
function tidy(text: string): string {
  return text
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/\bkafka_2\.\d+(?:\.\d+)?-(?=\d)/i, 'kafka ');
}

/**
 * A system that only follows the version belongs to software. After a device or another operating
 * system it is the kernel or the system version, not where something is installed.
 */
function chooseHost(found: ProductHit, ...splits: readonly HostSplit[]): HostSystem | undefined {
  const category = found.kind === 'product' ? found.product.category : undefined;
  const isSoftware = category !== 'os' && category !== 'device';
  return splits.find((split) => split.host && (split.isConnected || isSoftware))?.host;
}

function toCandidates(
  index: SnapshotIndex,
  { phrase, products, version }: Extract<ProductHit, { kind: 'products' }>,
  details: { readonly host?: HostSystem },
): Resolution {
  const all = products.map((product) => ({
    product,
    hit: readCycle(index, product, withEdition(product, phrase, details.host), version),
  }));
  const knowing = all.filter(({ hit }) => findsCycle(hit));
  return {
    outcome: 'ambiguous_product',
    candidates: knowing.length > 0 ? knowing : all,
    version: joinText(phrase, version),
    ...details,
  };
}

function toCycle(
  index: SnapshotIndex,
  { phrase, product, source, version }: Extract<ProductHit, { kind: 'product' }>,
  details: { readonly host?: HostSystem },
): Resolution {
  const edition = withEdition(product, phrase, details.host);
  const text = joinText(edition, version);
  const base = { product, source, version: text, ...details };
  const hit = readCycle(index, product, edition, version);

  switch (hit.kind) {
    case 'matched': {
      const { alternatives, by, cycle } = hit;
      const installed = readInstalled(product, cycle, [version, text], hit.installed);
      return {
        outcome: 'matched',
        ...base,
        alternatives,
        by,
        cycle,
        ...(installed && { installed }),
      };
    }
    case 'ambiguous':
      return { outcome: 'ambiguous_cycle', ...base, cycles: hit.cycles };
    case 'version_needed':
      return { outcome: 'version_needed', ...base };
    case 'none': {
      const { elsewhere, nearest } = hit;
      return { outcome: 'cycle_not_found', ...base, nearest, ...(elsewhere && { elsewhere }) };
    }
    default:
      return hit satisfies never;
  }
}

/** Office on a Mac is Office for Mac, which has cycles of its own. */
function withEdition(product: Product, phrase: string, host: HostSystem | undefined): string {
  const isMac = host?.product.name === 'macos' && SEPARATE_MAC_EDITIONS.has(product.name);
  return isMac ? joinText(phrase, 'for mac') : phrase;
}
