/**
 * @fileoverview Finds the operating system a text says the software runs on, and cuts it off so its
 * version is never read as the software's.
 * @module services/resolver/find-host
 */

import type { Product, SnapshotIndex } from '@/services/snapshot/snapshot-types.js';
import { findCycle } from './find-cycle.js';
import { searchModels } from './find-model.js';
import { compact, looksLikeVersion } from './normalize.js';
import { WINDOWS_FAMILY } from './resolver-tables.js';
import type { CycleHit, HostSystem } from './resolver-types.js';
import { findByYear, orServer } from './year-names.js';

/** Longest system name, as in `Red Hat Enterprise Linux Server`. */
const MAX_NAME_WORDS = 5;
/** Words read as a system's version, as in `High Sierra`. */
const VERSION_WORDS = 2;
/** The same for Windows, whose release has several parts: `10 Home version 22H2`. */
const WINDOWS_VERSION_WORDS = 5;

/** `for` is not here: `Office 2016 for Mac` is another product line, not an install location. */
const CONNECTOR =
  /(?:^|\s)(?:(?:(?:running|installed)\s)?(?:on|from|under|in)|running)\s(?:the\s)?/gi;

/** A Mac, whose system people give by its codename alone: `MacBook running Sonoma`. */
const MAC = /\b(?:imac|macbook|mac (?:mini|pro|studio))\b/i;

/** Where a text goes on to something other than the system: `on Windows 2019 with 24 cores`. */
const NEXT_CLAUSE = /[,;]| (?:and|at|behind|for|in|using|via|with)(?= |$)/i;

/** A text without the system it names. */
export interface HostSplit {
  readonly host?: HostSystem;
  /** Whether a word such as `on` introduced the system, or it only followed the version. */
  readonly isConnected?: boolean;
  /** The words cut off, from the system's name to the end: `Debian 11`. */
  readonly system?: string;
  readonly text: string;
}

/**
 * Cuts off the system in `OpenSSL 1.1.1k on RHEL 8.10`, `Apache 2.4.6 CentOS 7`, or `Pixel 6 Pro
 * Android 14`, with everything after it. The name has to be followed by a version that means one of
 * the system's cycles. After a connector a codename will do, or the end of the text. Expects single
 * spaces.
 */
export function splitHost(index: SnapshotIndex, text: string): HostSplit {
  // A Mac's own system goes by its codename alone, and only after the Mac.
  const mac = MAC.exec(text);
  const isAfterMac = (start: number) => mac !== null && start >= mac.index + mac[0].length;

  for (const connector of text.matchAll(CONNECTOR)) {
    const system = text.slice(connector.index + connector[0].length);
    const spoken = system.split(' ');
    const host =
      readSystem(index, spoken, { isConnected: true }) ??
      (isAfterMac(connector.index) ? readMacRelease(index, spoken) : undefined);
    if (host) {
      return { host, isConnected: true, system, text: text.slice(0, connector.index).trim() };
    }
  }

  const spoken = text.split(' ');
  let isFirst = true;
  let start = 0;
  for (let i = 1; i < spoken.length; i++) {
    start += (spoken[i - 1]?.length ?? 0) + 1;
    const after = spoken.slice(i, i + MAX_NAME_WORDS + WINDOWS_VERSION_WORDS);
    const before = text.slice(0, start).trim();
    const system = text.slice(start);
    const release = isAfterMac(start) ? readMacRelease(index, after) : undefined;
    if (release) return { host: release, isConnected: false, system, text: before };
    const host = readSystem(index, after, { isConnected: false });
    if (!host) continue;
    // The search across all devices is costly, so only the first system is checked for one.
    if (endsInVersion(spoken[i - 1] ?? '') || (isFirst && namesDevice(index, before))) {
      return { host, isConnected: false, system, text: before };
    }
    isFirst = false;
  }
  return { text };
}

/** Whether the text is a device's name, which need not end in a number: `Pixel 6 Pro`. */
function namesDevice(index: SnapshotIndex, text: string): boolean {
  const found = searchModels(index, text);
  return (
    found.kind === 'products' &&
    found.namesModel &&
    found.products.every(({ category }) => category === 'device')
  );
}

/** Reads an operating system's name and version at the start of the words. */
function readSystem(
  index: SnapshotIndex,
  spoken: readonly string[],
  { isConnected }: { readonly isConnected: boolean },
): HostSystem | undefined {
  // `(Debian 12.2.0-14)` is the build of a package or compiler, not a system.
  if (!/^\p{L}/u.test(spoken[0] ?? '')) return;
  for (let count = Math.min(MAX_NAME_WORDS, spoken.length); count > 0; count--) {
    const version = spoken.slice(count);
    const [rest = ''] = version.slice(0, WINDOWS_VERSION_WORDS).join(' ').split(NEXT_CLAUSE);
    const name = spoken.slice(0, count).join(' ');
    const [named, ...others] = index.names.get(compact(name)) ?? [];
    const byYear = isConnected && !named ? findByYear(index, name, rest) : undefined;
    const product = named ? orServer(index, named, rest) : byYear;
    if (product?.category !== 'os' || others.length > 0) continue;
    const [next] = version;
    if (next === undefined) return isConnected ? { product } : undefined;
    const isVersion =
      looksLikeVersion(next) ||
      /^(?:xp|vista)\b/i.test(next) ||
      (isConnected && startsWithCodename(index, product, version));
    if (!isVersion) return;
    const hit = readSystemVersion(index, product, version);
    if (hit.kind === 'matched') return { product, cycle: hit.cycle };
    return hit.kind === 'ambiguous' ? { product } : undefined;
  }
  return;
}

/** Reads a codename of macOS that follows a Mac. */
function readMacRelease(index: SnapshotIndex, spoken: readonly string[]): HostSystem | undefined {
  const macos = index.byName.get('macos');
  if (!macos || !startsWithCodename(index, macos, spoken)) return;
  const hit = readSystemVersion(index, macos, spoken);
  return hit.kind === 'matched' ? { product: macos, cycle: hit.cycle } : { product: macos };
}

/** Whether a codename comes first: `bookworm`, `High Sierra`, `Sonoma 14.8`. */
function startsWithCodename(
  index: SnapshotIndex,
  product: Product,
  words: readonly string[],
): boolean {
  return [1, VERSION_WORDS].some((count) => {
    const hit = findCycle(index, product, words.slice(0, count).join(' '));
    return hit.kind === 'matched' && hit.by === 'codename';
  });
}

/** Reads the version at the start of the words. For Windows, more words can settle which release. */
function readSystemVersion(
  index: SnapshotIndex,
  product: Product,
  words: readonly string[],
): CycleHit {
  const first = findCycle(index, product, words.slice(0, VERSION_WORDS).join(' '));
  if (!WINDOWS_FAMILY.has(product.name)) return first;
  const most = Math.min(WINDOWS_VERSION_WORDS, words.length);
  for (let count = VERSION_WORDS + 1; first.kind === 'ambiguous' && count <= most; count++) {
    const hit = findCycle(index, product, words.slice(0, count).join(' '));
    if (hit.kind === 'matched') return hit;
  }
  return first;
}

/** Whether a word is a version or ends in one: `2.4.6`, `Apache/2.4.6`. */
function endsInVersion(word: string): boolean {
  return looksLikeVersion(word.slice(Math.max(word.lastIndexOf('/'), word.lastIndexOf('-')) + 1));
}
