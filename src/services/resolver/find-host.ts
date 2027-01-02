/**
 * @fileoverview Finds the operating system a text says the software runs on, and cuts it off so its
 * version is never read as the software's.
 * @module services/resolver/find-host
 */

import type { Cycle, Product, SnapshotIndex } from '@/services/snapshot/snapshot-types.js';
import { cyclesOf } from './cycle-hit.js';
import { findCycle, mayHoldCodename, namesCodename } from './find-cycle.js';
import { searchModels } from './find-model.js';
import { BUILD_SLASH_DETAIL, isSystemDetail } from './known-words.js';
import { splitList } from './list-parts.js';
import { nameKeysAt } from './name-keys.js';
import { compact, compactEach, joinText, looksLikeVersion } from './normalize.js';
import { LTSC_RELEASES, WINDOWS_FAMILY } from './resolver-tables.js';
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
  const spoken = readSpoken(text);

  for (const connector of text.matchAll(CONNECTOR)) {
    const start = connector.index + connector[0].length;
    const at = spoken.starts.get(start);
    if (at === undefined) continue;
    const host =
      readSystem(index, spoken, at, { isConnected: true }) ??
      (isAfterMac(connector.index) ? readMacRelease(index, spoken, at) : undefined);
    if (host) {
      const before = text.slice(0, connector.index).trim();
      // In "iPhone iOS 17 on iOS 18" the second system cannot erase the first.
      const prefix = nameKeysAt(index, spoken.keyAt, 0, MAX_NAME_WORDS);
      if (
        prefix.some(
          (key, i) =>
            index.names.get(key)?.[0]?.category === 'device' &&
            i + 1 < at - 1 &&
            readSystem(index, spoken, i + 1, { isConnected: false }),
        )
      )
        break;
      return { host, isConnected: true, system: text.slice(start), text: before };
    }
  }

  let isFirst = true;
  for (const [start, at] of spoken.starts) {
    if (at === 0) continue;
    const cut = (host: HostSystem): HostSplit => ({
      host,
      isConnected: false,
      system: text.slice(start),
      text: text.slice(0, start).trim(),
    });
    const release = isAfterMac(start) ? readMacRelease(index, spoken, at) : undefined;
    if (release) return cut(release);
    const followsVersion = endsInVersion(spoken.words[at - 1] ?? '');
    // The search across all devices is costly, so only the first system is checked for one.
    if (!followsVersion && !isFirst) continue;
    const host = readSystem(index, spoken, at, { isConnected: false });
    if (!host) continue;
    const before = text.slice(0, start).trim();
    if (followsVersion || namesDevice(index, before, host)) return cut(host);
    isFirst = false;
  }
  return { text };
}

/** A text by its words, split at spaces. */
interface Spoken {
  /** The compact spelling of a word. All are worked out when a rule first asks for one. */
  readonly keyAt: (at: number) => string | undefined;
  /** The place of each word by the offset it starts at. */
  readonly starts: ReadonlyMap<number, number>;
  readonly words: readonly string[];
}

function readSpoken(text: string): Spoken {
  const words = text.split(' ');
  const starts = new Map<number, number>();
  let start = 0;
  for (const [at, word] of words.entries()) {
    starts.set(start, at);
    start += word.length + 1;
  }
  let keys: readonly string[] | undefined;
  const keyAt = (at: number) => {
    keys ??= compactEach(words);
    return keys[at];
  };
  return { keyAt, starts, words };
}

/** Whether the text is a device's name, which need not end in a number: `Pixel 6 Pro`. */
function namesDevice(index: SnapshotIndex, text: string, host: HostSystem): boolean {
  const named = index.names.get(compact(text));
  if (host.cycle && named?.length === 1 && named[0]?.category === 'device') return true;
  const found = searchModels(index, text);
  return (
    found.kind === 'products' &&
    found.namesModel &&
    found.products.every(({ category }) => category === 'device')
  );
}

/** The custom column with the system versions of a device, and the systems it may have run. */
export const DEVICE_SYSTEMS: ReadonlyMap<string, { column: string; systems: readonly string[] }> =
  new Map([
    ['apple-watch', { column: 'supportedWatchOsVersions', systems: ['watchos'] }],
    // An iPad ran iOS until iPadOS became a system of its own.
    ['ipad', { column: 'supportedIpadOsVersions', systems: ['ipados', 'ios'] }],
    ['iphone', { column: 'supportedIosVersions', systems: ['ios'] }],
  ]);

/** A device inventory can put the installed OS in the separate version field. */
export function deviceSystem(index: SnapshotIndex, version: string): HostSystem | undefined {
  const host = readSystem(index, readSpoken(version), 0, { isConnected: false });
  return host?.cycle ? host : undefined;
}

/** Android software labels that do not have their own product records. */
const ANDROID_LABELS = new Set([
  'oneui',
  'oneuicore',
  'samsungoneui',
  'samsungoneuicore',
  'oxygenos',
  'coloros',
  'miui',
  'hyperos',
  'emui',
  'magicos',
  'nothingos',
  'realmeui',
  'funtouchos',
  'originos',
  'zenui',
  'myux',
]);

/** Numbers following these labels describe the release itself. */
const RELEASE_DETAILS = new Set([
  'alpha',
  'beta',
  'rc',
  'build',
  'osbuild',
  'buildid',
  'buildnumber',
  'patch',
  'patchlevel',
  'securitypatch',
  'securitypatchlevel',
  'api',
  'apilevel',
  'sdk',
  'sdklevel',
]);

/**
 * A host prefix suffices for software inventories. For a device family, require one installed
 * release across the entire expression. A separate inventory item is no alternative release.
 */
export function confirmsDeviceSystem(
  index: SnapshotIndex,
  device: Product,
  host: HostSystem,
  system: string,
  namesModel: boolean,
): boolean {
  const apple = DEVICE_SYSTEMS.get(device.name);
  if (apple ? !apple.systems.includes(host.product.name) : host.product.tags.includes('apple'))
    return false;
  const [first, ...rest] = splitList(system);
  if (!first) return false;
  for (const [i, part] of rest.entries()) {
    if (isSystemDetail(part.text)) continue;
    if (namesCodename(host.product, part.text)) return false;
    if (!/\d/.test(part.text)) continue;
    // A product name can contain numbers or a separator, as in Veeam Backup & Replication.
    const previous = rest[i - 1];
    if (namesSeparateProduct(index, part.text)) continue;
    if (
      part.link &&
      previous &&
      namesSeparateProduct(index, `${previous.text} ${part.link} ${part.text}`)
    )
      continue;
    if (!explainsNumbers(index, host, part.text)) return false;
  }
  if (/[<>=~^!≥≤≠]/.test(first.text)) return false;
  const words = first.text.split(' ');
  const at = words.findIndex(looksLikeVersion);
  // The hyphens in an Android patch date and the slash in Build/<id> are not ranges of OS versions.
  const release = words
    .slice(Math.max(0, at))
    .join(' ')
    .replace(/\bsecurity patch(?: level)?:? \d{4}-\d\d-\d\d\b/gi, '');
  const rangeCheck = release.replace(BUILD_SLASH_DETAIL, '');
  if (/\b(?:to|or|through)\b|[|/<>+~^–—]|\.x\b|\.\.|\d-\d/i.test(rangeCheck)) return false;
  if (!host.cycle && (at < 0 || !namesModel)) return namesModel;
  const hit = findCycle(index, host.product, release);
  if (hit.kind === 'none' || hit.kind === 'version_needed' || hit.isRange) return false;
  if (host.cycle && (hit.kind !== 'matched' || hit.cycle !== host.cycle)) return false;
  // Windows editions can share the same release and build even when the track is unknown.
  return explainsNumbers(index, host, release, cyclesOf(hit));
}

interface DetailSegment {
  readonly inParens: boolean;
  readonly text: string;
}

/** Splits OS detail text into outer and bracketed segments; commas/semicolons split bracketed lists. */
function detailSegments(text: string): DetailSegment[] {
  const segments: DetailSegment[] = [];
  let depth = 0;
  let start = 0;
  const push = (end: number, inParens: boolean) => {
    const part = text.slice(start, end).trim();
    if (part !== '') segments.push({ inParens, text: part });
  };
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === '(' || ch === '[') {
      push(i, depth > 0);
      depth++;
      start = i + 1;
    } else if (ch === ')' || ch === ']') {
      push(i, depth > 0);
      if (depth > 0) depth--;
      start = i + 1;
    } else if (depth > 0 && (ch === ',' || ch === ';')) {
      push(i, true);
      start = i + 1;
    }
  }
  push(text.length, depth > 0);
  return segments;
}

/**
 * Every extra number needs its own explanation. An unknown label such as "now" may
 * introduce a replacement OS, even after a recognized build or a separate list item.
 */
function explainsNumbers(
  index: SnapshotIndex,
  host: HostSystem,
  text: string,
  releases?: readonly Cycle[],
): boolean {
  const windows = WINDOWS_FAMILY.has(host.product.name);
  let explained = Boolean(releases);
  let skipFirst = Boolean(releases);
  for (const { inParens, text: segment } of detailSegments(text)) {
    const words = segment.split(/[\s:]+/);
    let start = skipFirst && !inParens ? 1 : 0;
    if (!inParens) skipFirst = false;
    for (let i = start; i < words.length; i++) {
      const token = words[i] ?? '';
      if (!/\d/.test(token)) continue;
      const detail = words.slice(start, i).join(' ');
      const next = words[i + 1] ?? '';
      if (next && isSystemDetail(`${token} ${next}`)) {
        explained = true;
        start = i + 2;
        i++;
        continue;
      }
      if (isSystemDetail(token) || isSystemDetail(joinText(detail, token))) {
        explained = true;
        start = i + 1;
        continue;
      }
      // A caller can join the label to the number, e.g. "SDK31" or "now-17".
      const numbered = /^(\p{L}*?)[-_]?(?:v\.?)?\d/iu.exec(token);
      if (!numbered) return false;
      const label = compact(joinText(detail, numbered[1])).replace(/version$/, '');
      start = i + 1;
      explained = true;
      if (
        /^\d+(?:\.\d+)?-?(?:[kmgt]i?b|mm)$/i.test(token) ||
        (/^\d+(?:\.\d+)?$/.test(token) && /^(?:[kmgt]i?b|mm)$/i.test(next))
      )
        continue;
      if (
        releases &&
        host.product.tags.includes('apple') &&
        /^\d{1,2}[A-Z]\d{2,5}[a-z]?$/i.test(token)
      )
        continue;
      if (windows) {
        // A build after a comma must agree with the same cycle as an inline build.
        const build = /^(?:os)?build(?:id|number)?$/.test(label);
        const candidates = releases ?? (host.cycle && [host.cycle]);
        if (candidates?.every((cycle) => isWindowsCycleToken(cycle, token))) continue;
        if (build) return false;
        // A bare year can leave the edition open. It cannot select an LTSC cycle.
        if (!host.cycle && releases && !label && /^20\d\d$/.test(token)) continue;
      }
      if (RELEASE_DETAILS.has(label)) continue;
      if (host.product.tags.includes('apple') && label === 'safari') continue;
      if (host.product.name === 'android') {
        const code = host.cycle?.codename && compact(host.cycle.codename);
        if (ANDROID_LABELS.has(code && label.startsWith(code) ? label.slice(code.length) : label))
          continue;
      }
      // Never accept an unextracted separate product inside parentheses, where findOthers skips it.
      if (inParens) return false;
      const named = index.names.get(label);
      if (!named || named.some((product) => product.category === 'os')) return false;
    }
  }
  return explained;
}

/** A separate catalog product, optionally followed by a single release token. */
function namesSeparateProduct(index: SnapshotIndex, text: string): boolean {
  const last = text.lastIndexOf(' ');
  const key = compact(text);
  const named =
    index.names.get(key) ?? (last < 0 ? undefined : index.names.get(compact(text.slice(0, last))));
  return (
    named !== undefined && named.length > 0 && named.every((product) => product.category !== 'os')
  );
}

/** Whether `rawToken` is a cycle token or exact build number of the matched Windows cycle. */
function isWindowsCycleToken(cycle: Cycle, rawToken: string): boolean {
  const clean = rawToken.toLowerCase();
  if (cycle.keys.nameTokens.includes(clean)) return true;
  const release = LTSC_RELEASES.get(clean);
  if (release && cycle.keys.nameWords.includes('lts') && cycle.keys.nameWords.includes(release))
    return true;
  const latest = cycle.latest?.name;
  if (!latest) return false;
  const build = latest.split('.')[2];
  if (!build) return false;
  for (const base of [build, latest]) {
    if (clean === base) return true;
    if (clean.startsWith(`${base}.`) && /^\d+$/.test(clean.slice(base.length + 1))) return true;
  }
  return false;
}

/** Reads the operating system whose name and version start at a word. */
function readSystem(
  index: SnapshotIndex,
  spoken: Spoken,
  at: number,
  { isConnected }: { readonly isConnected: boolean },
): HostSystem | undefined {
  // `(Debian 12.2.0-14)` is the build of a package or compiler, not a system.
  if (!/^\p{L}/u.test(spoken.words[at] ?? '')) return;
  const keys = nameKeysAt(
    index,
    (pos) => {
      const word = spoken.words[pos];
      if (word === undefined || /^[<>=~^!≥≤≠]/.test(word)) return;
      const key = spoken.keyAt(pos);
      return key === '' ? undefined : key;
    },
    at,
    MAX_NAME_WORDS,
  );
  for (let count = keys.length; count > 0; count--) {
    const [named, ...others] = index.names.get(keys[count - 1] ?? '') ?? [];
    if (named ? named.category !== 'os' : !isConnected) continue;
    const version = spoken.words.slice(at + count, at + count + WINDOWS_VERSION_WORDS);
    const [rest = ''] = version.join(' ').split(NEXT_CLAUSE);
    const name = spoken.words.slice(at, at + count).join(' ');
    const product = named ? orServer(index, named, rest) : findByYear(index, name, rest);
    if (product?.category !== 'os' || others.length > 0) continue;
    const [next] = version;
    if (next === undefined) return isConnected ? { product } : undefined;
    if (/^[<>=~^!≥≤≠]/.test(next) && /\d/.test(rest)) return { product };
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

/** Reads the codename of macOS at a word that follows a Mac. */
function readMacRelease(index: SnapshotIndex, spoken: Spoken, at: number): HostSystem | undefined {
  const macos = index.byName.get('macos');
  const said = joinText(spoken.keyAt(at), spoken.keyAt(at + 1));
  if (!macos || !mayHoldCodename(macos, said)) return;
  const version = spoken.words.slice(at, at + VERSION_WORDS);
  if (!startsWithCodename(index, macos, version)) return;
  const hit = readSystemVersion(index, macos, version);
  return hit.kind === 'matched' ? { product: macos, cycle: hit.cycle } : { product: macos };
}

/** Whether a codename comes first: `bookworm`, `High Sierra`, `Sonoma 14.8`. */
function startsWithCodename(
  index: SnapshotIndex,
  product: Product,
  words: readonly string[],
): boolean {
  return [1, VERSION_WORDS].some((count) => {
    const text = words.slice(0, count).join(' ');
    if (!namesCodename(product, text)) return false;
    const hit = findCycle(index, product, text);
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
