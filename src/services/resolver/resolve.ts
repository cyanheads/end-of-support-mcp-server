/**
 * @fileoverview Resolves free text to a product and a release cycle. Pure: no clock, no I/O, and it
 * never throws. Every miss is a result that names what came closest.
 * @module services/resolver/resolve
 */

import type { Cycle, Product, SnapshotIndex } from '@/services/snapshot/snapshot-types.js';
import { findsCycle } from './cycle-hit.js';
import { findCycle } from './find-cycle.js';
import { confirmsDeviceSystem, deviceSystem, type HostSplit, splitHost } from './find-host.js';
import { findProduct } from './find-product.js';
import { type FindProduct, findManaged } from './find-service.js';
import { isIdentifier, splitIdentifiers } from './identifiers.js';
import { inventoryRows } from './inventory-rows.js';
import { firstRequirement, type ListPart, splitList } from './list-parts.js';
import { joinText, words } from './normalize.js';
import { withSystem } from './product-hit.js';
import { productLine } from './product-line.js';
import { readCycle, readCycles } from './read-cycle.js';
import { LINUX_TAG, SEPARATE_MAC_EDITIONS, WINDOWS_FAMILY } from './resolver-tables.js';
import type { HostSystem, ProductHit, Resolution } from './resolver-types.js';
import { siblingRelease } from './shared-name.js';
import { suggestName } from './suggest-name.js';
import { tidy } from './tidy-text.js';
import { readInstalled } from './version-token.js';

/**
 * Resolves a product text and an optional version text. `product` may hold everything: a name, a
 * device model, a whole phrase, a container image, a CPE, or a package URL. `version` may be a
 * version, codename, build, edition, or pasted command output.
 */
export function resolve(index: SnapshotIndex, product: string, version = ''): Resolution {
  const found = resolveWhole(index, productLine(product), version);
  if (isIdentifier(product.trim())) return found;
  const [first, ...rest] = splitList(product);
  if (!first || rest.length === 0) return found;
  const alone = resolveWhole(index, first.text, version);
  const result =
    chooseFirst(index, { alone, found, first, rest }, version) ?? withoutRest(found, alone);
  if (!result.uncheckedSystem) return result;
  // The full read checks all numbers for conflicting versions. Later inventory items have their own notices.
  const system = alone.uncheckedSystem ?? splitHost(index, tidy(first.text)).system;
  return system ? { ...result, uncheckedSystem: system } : result;
}

/** A text with several parts, read as a whole and by its first part alone. */
interface ListReading {
  readonly alone: Resolution;
  readonly first: ListPart;
  readonly found: Resolution;
  readonly rest: readonly ListPart[];
}

/**
 * The first entry of a list, when the text as a whole was read wrong. A second name reads as a word
 * between the first and its version in `nginx, Redis 6`. The number behind a name written twice wins
 * over the one in front: 8.0 in `MySQL 5.7, MySQL 8.0`. Undefined when the whole stands.
 */
function chooseFirst(
  index: SnapshotIndex,
  { alone, first, found, rest }: ListReading,
  version: string,
): Resolution | undefined {
  if (alone.outcome === 'product_not_found') return;
  if (found.outcome === 'product_not_found' || found.outcome === 'cycle_not_found') {
    const next = resolveWhole(index, rest[0]?.text ?? '', version);
    if (next.outcome === 'product_not_found') return;
    // With a version in front, both have to be entries for certain: `Office 2016, Mac` is one product.
    const isOpen = found.outcome === 'product_not_found' && !/\d/.test(first.text);
    if (!isOpen && !(namesRelease(alone) && namesRelease(next))) return;
    const isSame = 'product' in alone && 'product' in next && alone.product === next.product;
    return isSame && !namesRelease(alone) ? next : alone;
  }
  if (version !== '' || productOf(alone) !== productOf(found)) return;
  if (!namesRelease(alone) || !namesRelease(found)) return;
  // The whole takes one end of the range: 14 in `"node": ">=14", "npm": ">=6"`.
  if (alone.outcome === 'ambiguous_cycle' && alone.isRange && found.outcome === 'matched') {
    return alone;
  }
  if (namesSame(alone, found)) return;
  const isLater = rest.some(({ text }) => namesSame(resolveWhole(index, text, ''), found));
  return isLater ? alone : undefined;
}

/**
 * The answer for the whole with the version text of the first entry, when that says the same by itself:
 * `14` in `PostgreSQL 14, Redis 6`.
 */
function withoutRest(found: Resolution, alone: Resolution): Resolution {
  if (!('product' in found && 'product' in alone) || found.product !== alone.product) return found;
  const [releases, own] = [releasesOf(found), releasesOf(alone)];
  const isSame =
    found.outcome === alone.outcome &&
    installedText(found) === installedText(alone) &&
    releases.length === own.length &&
    releases.every((cycle) => own.includes(cycle));
  return isSame ? { ...found, version: alone.version } : found;
}

function installedText(found: Resolution): string | undefined {
  return found.outcome === 'matched' ? found.installed?.text : undefined;
}

function productOf(found: Resolution): Product | undefined {
  return 'product' in found ? found.product : undefined;
}

function namesRelease(found: Resolution): boolean {
  return releasesOf(found).length > 0;
}

/** Whether two answers share a release. */
function namesSame(a: Resolution, b: Resolution): boolean {
  const cycles = new Set(releasesOf(a));
  return releasesOf(b).some((cycle) => cycles.has(cycle));
}

function releasesOf(found: Resolution): readonly Cycle[] {
  if (found.outcome === 'matched') return [found.cycle];
  return found.outcome === 'ambiguous_cycle' ? found.cycles : [];
}

function resolveWhole(index: SnapshotIndex, product: string, version: string): Resolution {
  const whole = tidy(firstRequirement(product));
  const isScanned = isIdentifier(whole);
  const [productText = whole] = isScanned ? splitIdentifiers(whole) : [normalizeStream(whole)];
  const named: HostSplit = isScanned ? { text: productText } : splitHost(index, productText);
  const versionText = normalizeStream(
    tidy(inventoryRows(version, index, productText)?.tree ?? firstRequirement(version)),
  );
  const sent = splitHost(index, versionText);

  const found = resolveFields(index, productText, versionText, named, sent);
  if (found.outcome !== 'cycle_not_found' && found.outcome !== 'product_not_found') return found;
  const sibling = siblingRelease(index, named.text || productText, sent.text, found);
  if (!sibling) return found;
  const alternate = toCycle(
    index,
    { ...sibling, kind: 'product', phrase: '', source: { kind: 'text' } },
    found.host ? { host: found.host } : {},
  );
  return namesRelease(alternate) ? alternate : found;
}

/** Explicit CentOS Stream spellings outside `/` and `:` image boundaries. */
const CENTOS_STREAM =
  /(^|[ (["'])centos(?:(?:[ _-]linux)?(?:[ _-]release)?[ _-]?(\d+(?:\.\d+)*)[ _-]?(?:stream|\(stream\))|[ _-](?:stream|\(stream\))(?:[ _-]release)?[ _-]?(\d+(?:\.\d+)*|\(\d+(?:\.\d+)*\)))(?=$|[ ,;.!?)\]"'])/gi;

/** Put the release qualifier inside the name before the text is split into software and host. */
function normalizeStream(text: string): string {
  return text.replace(
    CENTOS_STREAM,
    (_, lead: string, before: string | undefined, after: string | undefined) =>
      `${lead}CentOS Stream ${(before ?? after ?? '').replaceAll(/[()]/g, '')}`,
  );
}

function resolveFields(
  index: SnapshotIndex,
  productText: string,
  versionText: string,
  named: HostSplit,
  sent: HostSplit,
): Resolution {
  const text = named.text || productText;
  const isScanned = isIdentifier(productText);
  const find = findOnce(index);
  const managed = isScanned
    ? undefined
    : findManaged(
        index,
        { text, whole: productText, host: named.host?.product },
        { text: sent.text, whole: versionText, host: sent.host?.product },
        find,
      );
  const stream =
    /^centos(?: linux)?(?: \d+)?$/i.test(text) &&
    /^(?:(?:centos[ _-]?)?stream(?:$|[ _-]|\d)|\d+(?:\.\d+)*[ _-]?(?:stream\b|\(stream\)))/i.test(
      sent.text,
    );
  const hit =
    managed ??
    (stream
      ? find(
          text.replace(/^centos(?: linux)?/i, 'CentOS Stream'),
          sent.text.replace(/^(?:centos[ _-]?)?stream[ _-]?/i, ''),
        )
      : find(text, sent.text));
  if (hit.kind === 'product' && hit.product.category === 'device') {
    const separate =
      sent.text &&
      (hit.phrase ? splitHost(index, `on ${sent.text}`).host : deviceSystem(index, sent.text));
    const host = named.host ?? sent.host ?? separate;
    if (host) {
      const system = named.system ?? sent.system ?? sent.text;
      const conflict = (named.host && sent.host) || ((named.host || sent.host) && separate);
      const confirmed =
        !conflict && confirmsDeviceSystem(index, hit.product, host, system, hit.phrase !== '');
      const device = named.host || sent.host || hit.phrase ? hit : { ...hit, version: '' };
      const result = toCycle(index, device, confirmed ? { host } : {});
      return !confirmed && named.system ? { ...result, uncheckedSystem: named.system } : result;
    }
  }
  const own = readOwnSystem(index, hit, sent);
  const found = own ?? hit;
  const host = own ? chooseHost(found, named) : chooseHost(found, named, sent);
  const details = host ? { host } : {};

  if (found.kind === 'none') {
    const { closest, hardwareId, isUnlistedService, separateLifecycle, vendor } = found;
    const isSilent =
      closest.length === 0 &&
      !isUnlistedService &&
      !separateLifecycle &&
      !hardwareId &&
      !isScanned &&
      !vendor;
    return {
      outcome: 'product_not_found',
      closest: isSilent ? suggestName(index, text) : closest,
      ...details,
      ...(isUnlistedService && { isUnlistedService }),
      ...(separateLifecycle && { separateLifecycle }),
      ...(vendor && { vendor }),
      ...(hardwareId && { hardwareId }),
    };
  }
  if (found.kind === 'products') return toCandidates(index, found, details);
  return toCycle(index, found, details);
}

/**
 * Finds products for one input, each pair of texts once. The rules for managed services read the
 * input without the services in it, which is often the input as it is.
 */
function findOnce(index: SnapshotIndex): FindProduct {
  const found = new Map<string, ProductHit>();
  return (text, version) => {
    const key = JSON.stringify([text, version]);
    const hit = found.get(key) ?? findProduct(index, text, version);
    found.set(key, hit);
    return hit;
  };
}

/**
 * `MacBook running Sonoma` sent for macOS: the system cut from the version is the one asked about, so
 * its words are the version. A release in front of it is another one: `22.04 on Ubuntu 20.04`.
 */
function readOwnSystem(
  index: SnapshotIndex,
  found: ProductHit,
  { host, system, text }: HostSplit,
): ProductHit | undefined {
  if (found.kind !== 'product' || host?.product !== found.product || !system) return;
  const [first] = words(text).filter((word) => !found.product.terms.nameWords.has(word));
  if (first !== undefined && findsCycle(findCycle(index, found.product, first))) return;
  return { ...found, version: system };
}

/**
 * A system that only follows the version is the one beneath it. After another operating system it is
 * the kernel, not where something is installed.
 */
function chooseHost(found: ProductHit, ...splits: readonly HostSplit[]): HostSystem | undefined {
  const isSystem = found.kind === 'product' && found.product.category === 'os';
  return splits.find((split) => split.host && (split.isConnected || !isSystem))?.host;
}

function toCandidates(
  index: SnapshotIndex,
  { phrase, products, version }: Extract<ProductHit, { kind: 'products' }>,
  details: { readonly host?: HostSystem },
): Resolution {
  const all = readCycles(index, products, phrase, version).map(({ hit, product }) => {
    const edition = withEdition(product, phrase, details.host);
    return { product, hit: edition === phrase ? hit : readCycle(index, product, edition, version) };
  });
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
  { product, source, ...fields }: Extract<ProductHit, { kind: 'product' }>,
  details: { readonly host?: HostSystem },
): Resolution {
  const edition = withEdition(product, fields.phrase, details.host);
  const { phrase, version } = withSystem(
    product,
    { phrase: edition, version: fields.version },
    nameSystem(details.host),
  );
  const text = joinText(phrase, version);
  const base = { product, source, version: text, ...details };
  const hit = readCycle(index, product, phrase, version);

  switch (hit.kind) {
    case 'matched': {
      const { alternatives, by, cycle, isRange } = hit;
      const installed = isRange
        ? undefined
        : readInstalled(
            product,
            cycle,
            hit.exactText ? [hit.exactText] : [version, text],
            hit.installed,
          );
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
      return {
        outcome: 'ambiguous_cycle',
        ...base,
        cycles: hit.cycles,
        ...(hit.isRange && { isRange: true }),
      };
    case 'version_needed':
      return { outcome: 'version_needed', ...base };
    case 'none': {
      const { elsewhere, hardwareId, nearest, unmatchedVersions } = hit;
      return {
        outcome: 'cycle_not_found',
        ...base,
        ...(hit.unreadableRequirement && { unreadableRequirement: true }),
        nearest,
        ...(unmatchedVersions && { unmatchedVersions }),
        ...(elsewhere && { elsewhere }),
        ...(hardwareId && { hardwareId }),
      };
    }
    default:
      return hit satisfies never;
  }
}

/** The word that cycles made for one system have in their name. Empty for any other system. */
function nameSystem(host: HostSystem | undefined): string {
  if (!host) return '';
  if (WINDOWS_FAMILY.has(host.product.name)) return 'windows';
  return host.product.tags.includes(LINUX_TAG) ? 'linux' : '';
}

/** Office on a Mac is Office for Mac, which has cycles of its own. */
function withEdition(product: Product, phrase: string, host: HostSystem | undefined): string {
  const isMac = host?.product.name === 'macos' && SEPARATE_MAC_EDITIONS.has(product.name);
  return isMac ? joinText(phrase, 'for mac') : phrase;
}
