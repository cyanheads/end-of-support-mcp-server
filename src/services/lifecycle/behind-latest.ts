/**
 * @fileoverview Compares an installed version with the newest patch of its cycle. Several products
 * number installs and releases on different scales, so anything but a clear comparison is `unknown`.
 * @module services/lifecycle/behind-latest
 */

import { BRANCH_COMPONENTS } from '@/services/resolver/build-number.js';
import { contract, numericParts, startsWithNumbers } from '@/services/resolver/normalize.js';
import {
  BRANCH_NUMBERED,
  BUILD_NUMBERED,
  JAVA_TAG,
  WINDOWS_FAMILY,
} from '@/services/resolver/resolver-tables.js';
import type { Resolution, VersionToken } from '@/services/resolver/resolver-types.js';

/** Whether a newer patch of the installed cycle exists. */
export const BEHIND_LATEST = ['yes', 'no', 'unknown'] as const;
export type BehindLatest = (typeof BEHIND_LATEST)[number];

type MatchedResolution = Extract<Resolution, { outcome: 'matched' }>;

/** A version as numbers and whatever follows them. */
interface Version {
  readonly numbers: readonly number[];
  readonly tail: string;
}

/** `-rc.1`, ` beta`, `b3`. A single letter needs a number, since `1.1.1b` is a patch. */
const PRERELEASE =
  /^(?:[-.~_+ ]?(?:alpha|beta|rc|cr|pre|preview|dev|snapshot|milestone|nightly|canary|next|ea)(?![a-z])|[-.~_+]?[abcm][-.]?\d)/;

/** An SDK version has a third component of 100 or more: SDK 8.0.100 shipped with runtime 8.0.0. */
const FIRST_DOTNET_SDK_PATCH = 100;

/** The last Java version that was patched by update number. */
const LAST_JAVA_WITH_UPDATES = 8;

/**
 * Tells whether the matched install is behind the newest patch of its cycle. `isDistributionBuild`
 * says that the software may come from a Linux distribution, which fixes it under the old number.
 */
export function compareWithLatest(
  { cycle, installed, product, source, version }: MatchedResolution,
  isDistributionBuild: boolean,
): BehindLatest {
  if (!installed || !cycle.latest || isDistributionBuild || WINDOWS_FAMILY.has(product.name)) {
    return 'unknown';
  }
  const text = contract(version);
  const current = readInstalled(installed, text);
  if (PRERELEASE.test(current.tail)) return 'unknown';
  // The resolver strips image variants at the first hyphen, including a possible prerelease.
  if (source.kind === 'image' && source.tag) {
    const start = source.tag.startsWith('v') ? 1 : 0;
    if (
      source.tag.startsWith(installed.text, start) &&
      PRERELEASE.test(source.tag.slice(start + installed.text.length))
    ) {
      return 'unknown';
    }
  }
  const latest = readVersion(cycle.latest.name);
  if (latest.numbers.length === 0) return 'unknown';

  if (BUILD_NUMBERED.has(product.name)) {
    return compareBuilds(current.numbers, latest.numbers, cycle.custom?.latestGdr);
  }
  if (product.tags.includes(JAVA_TAG)) {
    const recorded =
      product.name === 'azul-zulu' ? cycle.custom?.latestJdkVersion : cycle.latest.name;
    return recorded ? compareJava(current, text, recorded) : 'unknown';
  }
  const { numbers } = cycle.keys;
  if (!numbers) return 'unknown';
  // The branch alone is no driver: R580 for Windows is at 582.99.
  const isSameScale = BRANCH_NUMBERED.has(product.name)
    ? !startsWithNumbers(numbers, current.numbers)
    : startsWithNumbers(latest.numbers, numbers);
  if (!isSameScale) return 'unknown';
  if (product.name === 'dotnet' && (current.numbers[2] ?? 0) >= FIRST_DOTNET_SDK_PATCH) {
    return 'unknown';
  }

  const behind = compareVersions(current, latest);
  // The components of Symfony skip a patch that does not touch them.
  const isSymfonyComponent =
    product.name === 'symfony' &&
    source.kind === 'purl' &&
    source.base !== 'pkg:composer/symfony/symfony';
  return isSymfonyComponent && behind === 'yes' ? 'unknown' : behind;
}

/** The numbers decide when they differ. Otherwise only like tails can be compared. */
function compareVersions(current: Version, latest: Version): BehindLatest {
  const shared = Math.min(current.numbers.length, latest.numbers.length);
  for (let i = 0; i < shared; i++) {
    const difference = (current.numbers[i] ?? 0) - (latest.numbers[i] ?? 0);
    if (difference !== 0) return difference < 0 ? 'yes' : 'no';
  }
  if (current.numbers.length > latest.numbers.length) return latest.tail === '' ? 'no' : 'unknown';
  if (current.numbers.length < latest.numbers.length) return 'unknown';
  if (startsWithTail(current.tail, latest.tail)) return 'no';
  const [letter, latestLetter] = [readLetter(current.tail), readLetter(latest.tail)];
  if (letter === undefined || latestLetter === undefined) return 'unknown';
  return letter < latestLetter ? 'yes' : 'no';
}

/**
 * SQL Server is patched in two branches: security fixes alone, and cumulative updates. An install is
 * current when it is the newest of either.
 */
function compareBuilds(
  installed: readonly number[],
  latest: readonly number[],
  securityBuild: string | null | undefined,
): BehindLatest {
  const isBuild = installed.length > BRANCH_COMPONENTS;
  if (!isBuild || !startsWithNumbers(installed, latest.slice(0, BRANCH_COMPONENTS))) {
    return 'unknown';
  }
  const current = { numbers: installed, tail: '' };
  if (securityBuild) {
    const isCurrentBranch = numericParts(securityBuild).every((part, i) => part === installed[i]);
    if (isCurrentBranch) return 'no';
  }
  return compareVersions(current, { numbers: latest, tail: '' });
}

/** Java 8 and older count updates (`8u381`, `1.8.0_381`). Later versions are plain numbers. */
function compareJava(current: Version, text: string, recorded: string): BehindLatest {
  if ((current.numbers[0] ?? 0) <= LAST_JAVA_WITH_UPDATES) {
    const [update, latestUpdate] = [readJavaUpdate(text), readJavaUpdate(contract(recorded))];
    if (update === undefined || latestUpdate === undefined) return 'unknown';
    return update < latestUpdate ? 'yes' : 'no';
  }
  const latest = readVersion(recorded);
  // The second component of a Java version is always 0. A vendor's own numbers use it.
  const isJavaScale = ({ numbers }: Version) => (numbers[1] ?? 0) === 0;
  const isSameScale =
    current.numbers[0] === latest.numbers[0] && isJavaScale(current) === isJavaScale(latest);
  return isSameScale ? compareVersions(current, latest) : 'unknown';
}

/** The update number in `8u381`, `java 8 u381`, `1.8.0_381`, `8.0.381`, or Corretto's `8.381.08.1`. */
function readJavaUpdate(text: string): number | undefined {
  const update =
    /\b[5-8](?:\.0)? ?u(\d+)/.exec(text) ??
    /\b1\.[5-8]\.0(?:[_.]| ?u)(\d+)/.exec(text) ??
    /\b8\.0\.(\d+)/.exec(text) ??
    // Zulu's own `8.100.0.201` has a single digit in third place.
    /\b8\.(\d{3})\.\d\d\./.exec(text);
  return update?.[1] === undefined ? undefined : Number(update[1]);
}

/** Adds what follows the number in the text to the number the resolver read. */
function readInstalled({ numbers, suffix, text: number }: VersionToken, text: string): Version {
  const start = text.indexOf(number + suffix);
  return { numbers, tail: start < 0 ? suffix : text.slice(start + number.length) };
}

function readVersion(name: string): Version {
  const text = contract(name);
  const number = /\d+(?:\.\d+)*/.exec(text);
  return number
    ? { numbers: numericParts(number[0]), tail: text.slice(number.index + number[0].length) }
    : { numbers: [], tail: text };
}

/**
 * Whether the text after the installed number says the same as the tail of the newest patch. An empty
 * tail is only like one that adds nothing to the number.
 */
function startsWithTail(tail: string, latest: string): boolean {
  if (latest === '') return /^(?:$|[\s,;)\]"']|\.(?!\w))/.test(tail);
  const [spoken, wanted] = [tail.trimStart(), latest.trimStart()];
  return spoken.startsWith(wanted) && !/^\w/.test(spoken.slice(wanted.length));
}

/** The single letter of `1.1.1k` and of `1.1.1k-fips`. */
function readLetter(tail: string): string | undefined {
  return /^([a-z])(?!\w)/.exec(tail)?.[1];
}
