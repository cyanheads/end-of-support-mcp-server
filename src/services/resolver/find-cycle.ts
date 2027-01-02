/**
 * @fileoverview Finds the release cycle a version text means within one product. The rules run from
 * the most to the least specific, and the first that applies decides.
 * @module services/resolver/find-cycle
 */

import type { Cycle, Product, SnapshotIndex } from '@/services/snapshot/snapshot-types.js';
import {
  BRANCH_COMPONENTS,
  cyclesInBranch,
  findBuildCycle,
  findDriverCycle,
  isBuild,
} from './build-number.js';
import { cyclesOf, elsewhere, findsCycle, fromCandidates, matched, oneOf } from './cycle-hit.js';
import { nearestCycles, placeCycles } from './cycle-numbers.js';
import { findModel } from './find-model.js';
import { findRuntime } from './find-runtime.js';
import { findLeadingAppleHardwareId } from './list-parts.js';
import { numericParts, startsWithNumbers, words } from './normalize.js';
import { findDistribution, findNamedProduct, orOtherProduct } from './other-product.js';
import { FLOATING_WORDS, QUALIFIERS, WINDOWS_FAMILY } from './resolver-tables.js';
import type { CycleHit } from './resolver-types.js';
import { SpelledText, VersionText } from './spelled-text.js';
import { findInRange } from './version-range.js';
import { type LocatedToken, readVersionTokens, scanPackages } from './version-token.js';
import { findWindowsCycle } from './windows-cycles.js';

/** Longest product name looked for in front of a version, in words. */
const MAX_NAME_WORDS = 5;

/** Finds the cycle that a single version text means. */
export function findCycle(index: SnapshotIndex, product: Product, version: string): CycleHit {
  return findCycleIn(index, product, new VersionText(version));
}

/** Like {@link findCycle}, for a text that is read for more than one product. */
export function findCycleIn(
  index: SnapshotIndex,
  product: Product,
  version: VersionText,
): CycleHit {
  if (version.text.trim() === '') return onlyCycle(product);
  const hardwareId = findLeadingAppleHardwareId(version.text);
  if (hardwareId) return { kind: 'none', nearest: [], hardwareId };
  const installed = findInstalledCycles(index, product, version);
  if (installed) return installed;
  const { readable } = version;
  const { text } = readable;
  // The signs of a range are lost on every later rule, which would read one of its ends.
  const allowed = findInRange(
    product,
    text,
    (one) => findCycle(index, product, one),
    version.text,
    index,
  );
  if (allowed)
    return allowed.kind === 'none' &&
      allowed.unreadableRequirement &&
      !version.text.includes('node_modules/')
      ? orOtherProduct(index, product, readable, allowed)
      : allowed;
  if (product.hasModels)
    return orOtherProduct(index, product, version, findModel(product, version.text));

  // MariaDB answers MySQL clients with a version like 5.5.5-10.6.16-MariaDB.
  if (product.name === 'mysql' && /\d-mariadb\b/.test(text)) {
    return orOtherProduct(index, product, new SpelledText('mariadb'), {
      kind: 'none',
      nearest: [],
    });
  }
  if (WINDOWS_FAMILY.has(product.name)) {
    return findWindowsName(product, text) ?? findWindowsCycle(index, product, text);
  }
  const exact = findByName(product, readable);
  if (exact) return exact;

  const runtime = product.name === 'aws-lambda' ? findRuntime(product, text) : undefined;
  if (runtime) return runtime;

  const named = findByCodename(product, readable);
  if (named) return agreeWithNumber(index, product, named);
  const tokens = readVersionTokens(product, text);
  return tokens.length === 0
    ? findByWords(index, product, readable)
    : findByTokens(index, product, readable, tokens);
}

/**
 * Whether a version text holds a codename of the product, whatever a number beside it says. Without
 * one, no cycle is ever found by its codename.
 */
export function namesCodename(product: Product, version: string): boolean {
  return findByCodename(product, new VersionText(version).readable) !== undefined;
}

/**
 * A quick look that rules out most texts before {@link namesCodename} takes them apart: whether the
 * letters of a codename are there at all, or those of its first word when that can stand for it.
 * `said` is compact.
 */
export function mayHoldCodename({ terms }: Product, said: string): boolean {
  return terms.codenames.some(
    ({ words: [first = '', ...others] }) =>
      said.includes(first) &&
      (first.length > MIN_CODENAME_WORD || others.every((word) => said.includes(word))),
  );
}

/** A product with one unnumbered cycle has nothing to tell apart. */
function onlyCycle(product: Product): CycleHit {
  const [first, ...rest] = product.cycles;
  return first && rest.length === 0 && !first.keys.numbers
    ? matched(first, 'name')
    : { kind: 'version_needed' };
}

/** Get-ExchangeServer reports a cumulative update for each server, omitting security and hotfix updates. */
const EXCHANGE_DISPLAY = /(?:^|\s)(\d+\.\d+) ?\(build (\d+\.\d+)\)/g;

/** Trees and server inventories can name several installations. No one of them speaks for the others. */
function findInstalledCycles(
  index: SnapshotIndex,
  product: Product,
  version: VersionText,
): CycleHit | undefined {
  if (product.name === 'msexchange') {
    const builds = Array.from(
      version.readable.text.matchAll(EXCHANGE_DISPLAY),
      ([, branch, build]) => `${branch}.${build}`,
    );
    if (builds.length > 0) {
      const other = findNamedProduct(index, product, version.readable.words, 'start');
      if (other) return elsewhere(other);
      // Use the display build for cycle lookup only. The original branch stays too coarse to compare patches.
      return combineInstalls(product, [...new Set(builds)], (value) => {
        const numbers = numericParts(value);
        return (
          findByBuild(product, product.cycles, numbers, BRANCH_COMPONENTS) ?? {
            kind: 'none',
            nearest: findNearest(product, numbers),
          }
        );
      });
    }
  }
  const scanned = scanPackages(product, version.text);
  if (!scanned) return;
  if (scanned.kind === 'standalone') {
    if (scanned.matched) {
      const hit = findCycle(index, product, scanned.version);
      return scanned.formula && hit.kind === 'matched' ? { ...hit, isRange: true } : hit;
    }
    const [other, ...extra] = index.purl.get(`pkg:npm/${scanned.pkg}`) ?? [];
    return other && extra.length === 0 && other !== product
      ? elsewhere(other)
      : { kind: 'none', nearest: [], unreadableRequirement: true };
  }
  return combineInstalls(product, scanned.versions, (value) => findCycle(index, product, value));
}

function combineInstalls(
  product: Product,
  versions: readonly string[],
  read: (value: string) => CycleHit,
): CycleHit {
  const [first, ...more] = versions;
  if (!first) return { kind: 'version_needed' };
  if (more.length === 0) return read(first);
  const allowed = new Set<Cycle>();
  const unmatchedVersions: string[] = [];
  for (const value of versions) {
    const hit = read(value);
    if (!findsCycle(hit)) unmatchedVersions.push(value);
    for (const cycle of cyclesOf(hit)) allowed.add(cycle);
  }
  if (unmatchedVersions.length) return { kind: 'none', nearest: [], unmatchedVersions };
  return fromCandidates(
    product.cycles.filter((cycle) => allowed.has(cycle)),
    'version',
  );
}

/* ---------- names ---------- */

/**
 * Looks for a cycle whose name, label, or bare label is the whole text, with or without the
 * product's own name or a version word in front. A name wins over a label, since one Mandrel cycle's
 * label is another cycle's name.
 */
function findByName(product: Product, { compact: whole, text }: SpelledText): CycleHit | undefined {
  const spellings = [
    whole,
    ...product.terms.names
      .filter((name) => whole.startsWith(name) && whole.length > name.length)
      .map((name) => whole.slice(name.length)),
  ];
  const keys = new Set(
    spellings.flatMap((key) => [key, key.replace(/^(?:version|release|ver|v)(?=\d)/, '')]),
  );
  // `java8` is a runtime of AWS Lambda, and `Java 8` is what three of them are called.
  const isIdentifier = (cycle: Cycle) => product.name !== 'aws-lambda' || text.includes(cycle.name);
  for (const field of ['name', 'label', 'baseLabel'] as const) {
    const hits = product.cycles.filter(
      (cycle) => keys.has(cycle.keys[field]) && (field !== 'name' || isIdentifier(cycle)),
    );
    const [first, ...rest] = hits;
    if (!first) continue;
    if (rest.length > 0) return { kind: 'ambiguous', cycles: hits };
    // `Java 8 (AL1)` says more than `Java 8`, which its other builds are called as well.
    const isWrittenOut =
      !first.keys.numbers && field === 'label' && first.keys.label !== first.keys.baseLabel;
    // A label names the line that a bare number leaves open: `4.9 Edge`.
    return (
      withServicePacks(product, first) ??
      (field === 'name' ? withSameBuild(product, first) : undefined) ??
      matched(first, 'name', isWrittenOut ? [] : finerCycles(product, first))
    );
  }
  return;
}

/**
 * Looks for a Windows cycle by its name as the source writes it. Its label is not exact: `10 21H2`
 * fits every edition of that release, and only the rules for Windows know them all.
 */
function findWindowsName(product: Product, text: string): CycleHit | undefined {
  const last = text.slice(text.lastIndexOf(' ') + 1);
  const cycle = product.cycles.find(({ name }) => name === last);
  if (!cycle) return;
  const before = words(text.slice(0, text.length - last.length));
  if (withoutOwnName(product, before).length > 0) return;
  return withServicePacks(product, cycle) ?? matched(cycle, 'name');
}

/**
 * The siblings of a bare cycle whose service packs are cycles too. `SQL Server 2016` literally names
 * the 2016 original, which few people mean, so the bare name is ambiguous.
 */
function withServicePacks(product: Product, cycle: Cycle): CycleHit | undefined {
  const { numbers } = cycle.keys;
  if (!numbers || isServicePack(cycle)) return;
  const siblings = cyclesUnder(product, numbers);
  return siblings.some(isServicePack) ? { kind: 'ambiguous', cycles: siblings } : undefined;
}

/**
 * The lines of a release that get the same builds, for the one that is named by the number alone. Mule
 * 4.9 has an Edge and an LTS line, and an installation of either reports `4.9.16`.
 */
function withSameBuild(product: Product, { keys, latest }: Cycle): CycleHit | undefined {
  if (!keys.numbers || keys.suffix.length > 0 || !latest) return;
  const lines = cyclesUnder(product, keys.numbers).filter(
    (other) => other.latest?.name === latest.name,
  );
  return lines.length > 1 ? { kind: 'ambiguous', cycles: lines } : undefined;
}

/** The cycles whose number is exactly this one. */
function cyclesUnder(product: Product, numbers: readonly number[]): Cycle[] {
  return product.cycles.filter(({ keys }) => keys.numbers && sameNumbers(keys.numbers, numbers));
}

function isServicePack(cycle: Cycle): boolean {
  return cycle.keys.suffix.some((word) => /^sp\d/.test(word));
}

/** Other cycles under the same number or name: `4.7.1` for `4.7`, `java11.al2023` for `java11`. */
function finerCycles(product: Product, cycle: Cycle): Cycle[] {
  const { numbers } = cycle.keys;
  if (!numbers) return product.cycles.filter(({ name }) => name.startsWith(`${cycle.name}.`));
  return product.cycles.filter(
    (other) =>
      other !== cycle && other.keys.numbers && startsWithNumbers(other.keys.numbers, numbers),
  );
}

interface NamedCycles {
  readonly cycles: readonly Cycle[];
  /** The codename came after the number, as in `11 (bullseye)`. */
  readonly followsNumber: boolean;
  /** The text without a codename that holds a number, which would read as a version: `SQL16`. */
  readonly text: string;
}

/**
 * Looks for a codename, whole or by its first word. After a leading number only the words right
 * behind it count, since pasted output goes on to name other things.
 */
function findByCodename(product: Product, spelled: SpelledText): NamedCycles | undefined {
  const { text } = spelled;
  const { codenames } = product.terms;
  // Every rule below needs the first word of a codename.
  if (!codenames.some(({ words: [word = ''] }) => spelled.codenameWordSet.has(word))) return;
  const own = withoutOwnName(product, spelled.codenameWords);
  // A codename may be a number itself, as Visual Studio's are, so the start is looked at first.
  const leads = codenames.filter(({ words }) => words.every((word, at) => own[at] === word));
  const followsNumber = leads.length === 0 && /^v?\d/.test(own[0] ?? '');
  const spoken = followsNumber ? own.slice(1).filter((word) => !QUALIFIERS.has(word)) : own;
  const said = new Set(spoken);
  const whole = codenames.filter(({ words }) =>
    words.every((word, at) => (followsNumber ? spoken[at] === word : said.has(word))),
  );
  const first = codenames.filter(
    ({ words: [word = ''] }) => word === spoken[0] && word.length > MIN_CODENAME_WORD,
  );
  // `High Sierra` holds `Sierra`, so the longest codename wins.
  const named = leads.length > 0 ? leads : whole.length > 0 ? whole : first;
  const longest = Math.max(...named.map(({ words }) => words.length));
  const best = named.filter(({ words }) => words.length === longest);
  const [example] = best;
  if (!example) return;
  const isNumbered = example.words.some((word) => /\d/.test(word));
  return {
    cycles: best.map(({ cycle }) => cycle),
    followsNumber,
    text: isNumbered ? withoutWords(text, example.words) : text,
  };
}

/** A shorter first word is too common to stand for a codename: `Big`, `Ice`. */
const MIN_CODENAME_WORD = 3;

/** Cuts out the first place where the words stand in a row. */
function withoutWords(text: string, name: readonly string[]): string {
  const pattern = name.map((word) => word.replace(/[^\p{L}\p{N}]/gu, String.raw`\$&`));
  return text.replace(new RegExp(pattern.join(String.raw`[^\p{L}\p{N}]*`), 'u'), ' ').trim();
}

/** Checks a codename against the number beside it, so a contradiction is never read as a match. */
function agreeWithNumber(
  index: SnapshotIndex,
  product: Product,
  { cycles, followsNumber, text }: NamedCycles,
): CycleHit {
  const tokens = readVersionTokens(product, text);
  const numbered =
    tokens.length > 0 ? findByTokens(index, product, new SpelledText(text), tokens) : undefined;
  if (numbered?.kind === 'matched') {
    return cycles.includes(numbered.cycle) ? numbered : oneOf([...cycles, numbered.cycle]);
  }
  const both = numbered ? cyclesOf(numbered).filter((cycle) => cycles.includes(cycle)) : [];
  if (numbered && followsNumber && both.length === 0) return numbered;
  return fromCandidates(both.length > 0 ? both : cycles, 'codename');
}

/** Reads a text without any number: floating tags, or the words of a cycle's name. */
function findByWords(index: SnapshotIndex, product: Product, text: SpelledText): CycleHit {
  const spoken = text.nameWords;
  const isUnspecific = (word: string) => FLOATING_WORDS.has(word) || QUALIFIERS.has(word);
  if (spoken.every(isUnspecific) || FLOATING_WORDS.has(spoken[0] ?? '')) {
    return { kind: 'version_needed' };
  }
  const own = withoutOwnName(product, spoken);
  if (own.length === 0) return onlyCycle(product);
  const named = product.cycles.filter(
    ({ keys }) =>
      own.every((word) => keys.words.has(word) || QUALIFIERS.has(word) || PATCH_LEVEL.test(word)) &&
      keys.nameWords.every((word) => own.includes(word)),
  );
  const hit = named.length > 0 ? fromCandidates(named, 'name') : findUnfinished(product, text);
  return orOtherProduct(index, product, text, hit ?? { kind: 'none', nearest: [] });
}

/** What can follow a release's name without changing it: `Subscription Edition RTM`, `CU2`. */
const PATCH_LEVEL = /^(?:rtm|(?:cu|su|kb)\d+)$/;

/**
 * Looks for cycles named in words that hold all of the text: `Standard 7` is `standard-7-sp1`, the
 * only service pack recorded for it. A name with any other word left unsaid is only a candidate.
 */
function findUnfinished(product: Product, text: SpelledText): CycleHit | undefined {
  const own = withoutOwnName(product, text.nameWords).filter((word) => !QUALIFIERS.has(word));
  if (own.length === 0) return;
  const holding = product.cycles.filter(
    ({ keys }) => !keys.numbers && own.every((word) => keys.words.has(word)),
  );
  const [only, ...others] = holding.filter(({ keys }) =>
    keys.nameWords.every((word) => own.includes(word) || /^sp\d+$/.test(word)),
  );
  if (only && others.length === 0) return matched(only, 'name');
  return holding.length > 0 ? oneOf(holding) : undefined;
}

function withoutOwnName(product: Product, spoken: readonly string[]): readonly string[] {
  for (let count = Math.min(MAX_NAME_WORDS, spoken.length); count > 0; count--) {
    if (product.terms.names.includes(spoken.slice(0, count).join(''))) return spoken.slice(count);
  }
  return spoken;
}

/* ---------- numbers ---------- */

/**
 * Takes the leading number, unless a dotted one further on is a closer reading of the same release:
 * in `2022 17.8.3` both mean Visual Studio 17.8, in `18 npm 9.8` the second is another program's. A
 * build of another release than the one named leaves both open: `Exchange 2016 15.2.1544.4`.
 */
function findByTokens(
  index: SnapshotIndex,
  product: Product,
  text: SpelledText,
  [leading, dotted]: readonly LocatedToken[],
): CycleHit {
  if (!leading) return { kind: 'version_needed' };
  const hit = findByToken(index, product, text, leading);
  if (!dotted || dotted.start === leading.start) return hit;
  const closer = findByToken(index, product, text, dotted);
  const isSame = closer.kind === 'matched' && cyclesOf(hit).includes(closer.cycle);
  if (findsCycle(hit) && findsCycle(closer) && !isSame && isBuild(product, dotted.numbers)) {
    return oneOf([...new Set([...cyclesOf(hit), ...cyclesOf(closer)])]);
  }
  const isCloser = isSame || !findsCycle(hit);
  return isCloser ? withNumber(closer, dotted) : withNumber(hit, leading);
}

function withNumber(hit: CycleHit, { numbers, suffix, text }: LocatedToken): CycleHit {
  return hit.kind === 'matched' ? { ...hit, installed: { numbers, suffix, text } } : hit;
}

function findByToken(
  index: SnapshotIndex,
  product: Product,
  text: SpelledText,
  token: LocatedToken,
): CycleHit {
  const before = wordsBefore(product, text.text, token);
  const named = findNamedProduct(index, product, before, 'end');
  const isKernel = (named ?? product).name === 'linux';
  const other = (isKernel && findSystemRelease(index, product, before, token)) || named;
  if (other) return elsewhere(other);

  const spoken = text.nameWordSet;
  return (
    findByNumberWord(product, token) ??
    findByPrefix(product, token, spoken) ??
    findByLabelNumber(product, token, spoken) ??
    findBySoftwareNumber(product, token) ??
    findByBuild(product, product.cycles, token.numbers, BRANCH_COMPONENTS) ??
    findByBranch(product, token, spoken) ??
    findCoarser(product, token) ??
    findUnfinished(product, text) ??
    orOtherProduct(index, product, text, {
      kind: 'none',
      nearest: findNearest(product, token.numbers),
    })
  );
}

/**
 * The distribution that a number behind the word Linux is a release of: `CentOS Linux 7`. When it has
 * no such release the number is the kernel's.
 */
function findSystemRelease(
  index: SnapshotIndex,
  product: Product,
  before: readonly string[],
  token: LocatedToken,
): Product | undefined {
  const system = findDistribution(index, product, before);
  return system && findsCycle(findCycle(index, system, token.text)) ? system : undefined;
}

/** The words in front of a number that may name the product it belongs to. */
function wordsBefore(product: Product, text: string, token: LocatedToken): readonly string[] {
  const before = text.slice(0, token.start);
  // `uname -a` prints the host name between `Linux` and the kernel's version.
  if (product.name === 'linux' && /^linux \S+ $/.test(before)) return [];
  const spoken = words(before);
  // `Debian GNU/Linux 12`: after a distribution's name, Linux is part of it and not the kernel.
  const own = withoutOwnName(product, spoken);
  const isDistribution = product.category === 'os' && own !== spoken && own.at(-1) === 'linux';
  return isDistribution ? [] : spoken;
}

/** A number with letters that is itself a word of one cycle: `12L`, `19c`. */
function findByNumberWord(product: Product, token: LocatedToken): CycleHit | undefined {
  if (token.suffix === '') return;
  const word = token.text + token.suffix;
  const [only, ...rest] = product.cycles.filter((cycle) => cycle.keys.words.has(word));
  return only && rest.length === 0 ? matched(only, 'name') : undefined;
}

/** The cycles with the longest number that the version starts with, component by component. */
function findByPrefix(
  product: Product,
  token: LocatedToken,
  spoken: ReadonlySet<string>,
): CycleHit | undefined {
  const covering = product.cycles.filter(
    ({ keys }) => keys.numbers && startsWithNumbers(token.numbers, keys.numbers),
  );
  const longest = Math.max(...covering.map(({ keys }) => keys.numbers?.length ?? 0));
  const group = covering.filter(({ keys }) => keys.numbers?.length === longest);
  const [first] = group;
  if (!first) return;
  const hit = chooseVariant(product, group, token, longest, spoken);
  // A version as coarse as the cycle's name fits the cycles under that name as well.
  return hit.kind === 'matched' && token.numbers.length === longest
    ? {
        ...hit,
        alternatives: [...new Set([...hit.alternatives, ...finerCycles(product, hit.cycle)])],
      }
    : hit;
}

/** Cycles whose label counts differently from their name: SQL Server `2019` is `15.0`. */
function findByLabelNumber(
  product: Product,
  token: LocatedToken,
  spoken: ReadonlySet<string>,
): CycleHit | undefined {
  const group = product.cycles.filter(({ keys }) => {
    const [first] = keys.labelWords;
    return first === token.text + token.suffix || first === token.text;
  });
  return group.length > 0
    ? chooseVariant(product, group, token, token.numbers.length, spoken)
    : undefined;
}

/**
 * Cycles that give the version of the software they run beside their own number: Aurora `3 (MySQL 8.0)`.
 */
function findBySoftwareNumber(product: Product, token: LocatedToken): CycleHit | undefined {
  const group = product.cycles.filter(
    ({ keys }) => keys.softwareNumbers && startsWithNumbers(token.numbers, keys.softwareNumbers),
  );
  return group.length > 0 ? fromCandidates(group, 'version') : undefined;
}

/**
 * Chooses between cycles that share a number: the one whose patch level the text names, else the one
 * its build falls in, else the plain one. Service packs that are cycles make the plain one ambiguous,
 * and so does a line that gets the same builds, unless the text has the label's word for it.
 */
function chooseVariant(
  product: Product,
  group: readonly Cycle[],
  token: LocatedToken,
  numberLength: number,
  spoken: ReadonlySet<string>,
): CycleHit {
  const [first, ...rest] = group;
  if (first && rest.length === 0) return matched(first, 'version');

  const named = group
    .map((cycle) => ({ cycle, variant: variantWords(cycle) }))
    .filter(({ variant }) => variant.length > 0 && variant.every((word) => spoken.has(word)));
  const most = Math.max(...named.map(({ variant }) => variant.length));
  const [best, ...ties] = named.filter(({ variant }) => variant.length === most);
  if (best && ties.length === 0) {
    return withServicePacks(product, best.cycle) ?? matched(best.cycle, 'edition');
  }

  if (token.numbers.length > numberLength) {
    const byBuild = findByBuild(product, group, token.numbers, numberLength);
    if (byBuild) return byBuild;
  }
  const [plain, ...otherPlain] = group.filter((cycle) => cycle.keys.suffix.length === 0);
  if (plain && otherPlain.length === 0 && !group.some(isServicePack)) {
    const line = plain.keys.labelWords.filter((word) => !/\d/.test(word));
    const isNamed = line.length > 0 && line.every((word) => spoken.has(word));
    return (
      (isNamed ? undefined : withSameBuild(product, plain)) ??
      matched(
        plain,
        'version',
        group.filter((cycle) => cycle !== plain),
      )
    );
  }
  return { kind: 'ambiguous', cycles: group };
}

/** Words that set a cycle apart from others with its number: `sp3`, or `r2` and `sp2`. */
function variantWords({ keys }: Cycle): string[] {
  const levels = keys.labelWords.filter((word) => /^(?:r\d|(?:sp|tl|u)\d+)[a-z]?$/.test(word));
  return [...new Set([...keys.suffix, ...levels])];
}

function findByBuild(
  product: Product,
  cycles: readonly Cycle[],
  numbers: readonly number[],
  branchComponents: number,
): CycleHit | undefined {
  if (!isBuild(product, numbers) || numbers.length === BRANCH_COMPONENTS) return;
  const cycle = findBuildCycle(product, cycles, numbers, branchComponents);
  return cycle && matched(cycle, 'build_range');
}

/** A driver for Linux is always numbered as its branch is, so a text that says Linux has none here. */
function findByBranch(
  product: Product,
  { numbers }: LocatedToken,
  spoken: ReadonlySet<string>,
): CycleHit | undefined {
  const cycle = spoken.has('linux') ? undefined : findDriverCycle(product, numbers);
  return cycle && matched(cycle, 'build_range');
}

/**
 * Every cycle under a version coarser than the cycles: `redis 7` is three. A single one matches only
 * when what it adds is zero, as `9.0` does for `9`.
 */
function findCoarser(product: Product, { numbers }: LocatedToken): CycleHit | undefined {
  const under = product.cycles.filter(
    ({ keys }) => keys.numbers && startsWithNumbers(keys.numbers, numbers),
  );
  const [first, ...rest] = under;
  if (!first) return;
  const addsZeros = first.keys.numbers?.slice(numbers.length).every((part) => part === 0);
  return rest.length === 0 && addsZeros
    ? matched(first, 'version')
    : { kind: 'ambiguous', cycles: under };
}

/**
 * The closest cycles above and below a number. A build says nothing next to a name such as `2019`, so
 * for one newer than any recorded they are the cycles of its branch, newest first.
 */
function findNearest(product: Product, numbers: readonly number[]): Cycle[] {
  if (isBuild(product, numbers)) {
    return cyclesInBranch(product.cycles, numbers.slice(0, BRANCH_COMPONENTS))
      .map(({ cycle }) => cycle)
      .toReversed();
  }
  return nearestCycles(placeCycles(product.cycles, numbers), numbers);
}

function sameNumbers(a: readonly number[], b: readonly number[]): boolean {
  return a.length === b.length && startsWithNumbers(a, b);
}
