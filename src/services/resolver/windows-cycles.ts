/**
 * @fileoverview Cycle rules for Windows and Windows Server. Their cycle names combine a version, a
 * feature release, an edition track, and a service pack, so each part of the text is read on its own
 * and the answer is every cycle that satisfies all of them.
 * @module services/resolver/windows-cycles
 */

import type { Cycle, Product, SnapshotIndex } from '@/services/snapshot/snapshot-types.js';
import { fromCandidates, matched } from './cycle-hit.js';
import {
  EDITION_WORDS,
  FLOATING_WORDS,
  LTSC_RELEASES,
  QUALIFIERS,
  SEPARATE_PRODUCT_WORDS,
  SERVER_RELEASES,
} from './resolver-tables.js';
import type { CycleHit, MatchedBy } from './resolver-types.js';

/** The marketing names of the versions whose cycles are named by NT version. */
const NAMED_VERSIONS = new Map([
  ['vista', '6'],
  ['xp', '5'],
]);

const CONSUMER_EDITIONS = ['home', 'pro', 'professional', 'workstation', 'workstations'];
const VOLUME_EDITIONS = ['enterprise', 'education'];

/** The parts of a Windows text, in lowercase. */
interface WindowsText {
  readonly build: string | undefined;
  /** `22h2`, `1809`. */
  readonly release: string | undefined;
  readonly servicePack: string | undefined;
  readonly text: string;
  /** The source's own mark of an edition behind the release, `w` or `e`: `11 24H2 (E)`. */
  readonly track: string | undefined;
  readonly words: ReadonlySet<string>;
}

/** Finds the cycle of a product in the Windows family. `text` must be folded and contracted. */
export function findWindowsCycle(index: SnapshotIndex, product: Product, text: string): CycleHit {
  const parts: WindowsText = {
    text,
    words: new Set(text.match(/[a-z0-9.]+/g) ?? []),
    build: /(?<!\d)[12]\d{4}(?!\d)/.exec(text)?.[0] ?? /\b[56]\.\d\.(\d{4})\b/.exec(text)?.[1],
    release: /\b(?:2\dh[12]|1[5-9]0[3-9]|1511|2004)\b/.exec(text)?.[0],
    track: /\b(?:2\dh[12]|1[5-9]0[3-9]|1511|2004) \(?([ew])\b/.exec(text)?.[1],
    servicePack: /\bsp\d\b/.exec(text)?.[0],
  };

  const matching = product.cycles.filter(
    (cycle) => parts.build === undefined || buildOf(cycle) === parts.build,
  );
  if (matching.length === 0) return noCycleWithBuild(index, product, parts.build);
  return product.name === 'windows'
    ? findClientCycle(index, product, matching, parts)
    : findServerCycle(product, matching, parts);
}

/* ---------- Windows ---------- */

function findClientCycle(
  index: SnapshotIndex,
  product: Product,
  cycles: readonly Cycle[],
  parts: WindowsText,
): CycleHit {
  const { build, release, text, words } = parts;
  if (words.has('server')) return elsewhere(index.byName.get('windows-server'));
  if (names(words, ...(SEPARATE_PRODUCT_WORDS.get('windows') ?? []))) return elsewhere();

  const version = findClientVersion(parts);
  const servicing = /\blts[bc]\D{0,4}(20\d\d)\b|\b(20\d\d)\D{0,4}lts[bc]\b/.exec(text);
  const servicingYear = servicing?.[1] ?? servicing?.[2];
  if (!build && !version && !release && !servicingYear) return withoutNumber(product, words);

  let left = cycles.filter((cycle) => isServicePack(cycle, parts.servicePack));
  if (version) left = left.filter((cycle) => partsOf(cycle)[0] === version);
  if (release) left = left.filter((cycle) => partsOf(cycle).includes(release));
  if (servicingYear) {
    const servicingRelease = LTSC_RELEASES.get(servicingYear);
    left = left.filter(
      (cycle) =>
        servicingRelease !== undefined &&
        partsOf(cycle).includes(servicingRelease) &&
        partsOf(cycle).includes('lts'),
    );
  }
  const edition = keepEdition(left, parts);
  const by: MatchedBy = build ? 'build' : edition.named ? 'edition' : 'name';
  return fromCandidates(edition.cycles, by);
}

function findClientVersion({ text, words }: WindowsText): string | undefined {
  for (const [name, version] of NAMED_VERSIONS) if (words.has(name)) return version;
  return /(?<![\d.])(?:7|8\.1|8|10|11)(?![\d.])/.exec(text)?.[0];
}

/**
 * Keeps the cycles of the edition the text names. `w` cycles are Home and Pro, `e` cycles Enterprise
 * and Education, and a cycle with neither is every edition. "Pro Education" is a Pro edition.
 */
function keepEdition(
  cycles: readonly Cycle[],
  { track, words }: WindowsText,
): { cycles: readonly Cycle[]; named: boolean } {
  const isLongTerm = names(words, 'ltsc', 'ltsb', 'lts');
  const left = isLongTerm ? cycles.filter((cycle) => partsOf(cycle).includes('lts')) : cycles;
  const without = (...tracks: string[]) =>
    left.filter((cycle) => !partsOf(cycle).some((part) => tracks.includes(part)));

  if (words.has('iot')) {
    return { named: true, cycles: left.filter((cycle) => partsOf(cycle).includes('iot')) };
  }
  // `Pro Education` is one edition. Any other pair contradicts itself, so both tracks stay open.
  const isConsumer = track === 'w' || names(words, ...CONSUMER_EDITIONS);
  const isVolume = track === 'e' || names(words, ...VOLUME_EDITIONS);
  const isProEducation = words.has('education') && !names(words, 'home', 'enterprise');
  if (isConsumer && isVolume && !isProEducation)
    return { named: false, cycles: without('iot', 'lts') };
  if (isConsumer) {
    return { named: true, cycles: without('e', 'lts', 'iot') };
  }
  if (isVolume) {
    return { named: true, cycles: isLongTerm ? without('w', 'iot') : without('w', 'iot', 'lts') };
  }
  return { named: isLongTerm, cycles: left };
}

/* ---------- Windows Server ---------- */

/**
 * A year decides, and R2 has to agree with it. The release in `Windows Server 2019 (1809)` only
 * repeats the year, but a release of its own, as in `2022 23H2`, is a separate cycle.
 */
function findServerCycle(product: Product, cycles: readonly Cycle[], parts: WindowsText): CycleHit {
  const { build, release, servicePack, text, words } = parts;
  const year = /\b(?:2000|2003|2008|2012|2016|2019|202[25-9]|20[3-9]\d)\b/.exec(text)?.[0];
  const isSeparateRelease = release !== undefined && SERVER_RELEASES.get(year ?? '') !== release;

  if (year && !isSeparateRelease) {
    const named = cycles.filter(
      (cycle) => partsOf(cycle)[0] === year && partsOf(cycle).includes('r2') === words.has('r2'),
    );
    const packed = named.filter((cycle) => partsOf(cycle).includes(servicePack ?? ''));
    return fromCandidates(packed.length > 0 ? packed : named, 'name');
  }
  if (release) {
    const [named] = cycles.filter((cycle) => partsOf(cycle)[0] === release);
    // Windows Server 2019 is version 1809 as well.
    const others = cycles.filter(({ name }) => SERVER_RELEASES.get(name) === release);
    return named ? matched(named, build ? 'build' : 'name', others) : elsewhere();
  }
  if (build) return fromCandidates(cycles, 'build');
  return withoutNumber(product, words);
}

/* ---------- shared ---------- */

/**
 * A text without a number asks for the version when it only names the product, its editions, or
 * whatever is newest. Any other word makes it something else.
 */
function withoutNumber(product: Product, words: ReadonlySet<string>): CycleHit {
  const editions = product.name === 'windows' ? 'windows' : 'windows-server';
  const known = [
    ...product.terms.nameWords,
    ...(EDITION_WORDS.get(editions) ?? []),
    ...QUALIFIERS,
    ...FLOATING_WORDS,
  ];
  // The words of the text are split at hyphens: `hyper-v`, `64-bit`.
  const isKnown = words.isSubsetOf(new Set(known.flatMap((word) => word.split('-'))));
  return isKnown ? { kind: 'version_needed' } : elsewhere();
}

/** A build of the other family names that family. */
function noCycleWithBuild(
  index: SnapshotIndex,
  product: Product,
  build: string | undefined,
): CycleHit {
  const family = ['windows', 'windows-server'].flatMap((name) => index.byName.get(name) ?? []);
  return elsewhere(
    family.find((other) => other !== product && other.cycles.some((c) => buildOf(c) === build)),
  );
}

function elsewhere(product?: Product): CycleHit {
  return { kind: 'none', nearest: [], ...(product && { elsewhere: product }) };
}

function names(words: ReadonlySet<string>, ...wanted: readonly string[]): boolean {
  return wanted.some((word) => words.has(word));
}

/** Only the last service pack of an old version is recorded, so an earlier one is a different build. */
function isServicePack(cycle: Cycle, servicePack: string | undefined): boolean {
  if (!servicePack) return true;
  const recorded = partsOf(cycle).filter((part) => /^sp\d$/.test(part));
  return recorded.length === 0 || recorded.includes(servicePack);
}

function partsOf(cycle: Cycle): string[] {
  return cycle.name.split('-');
}

/** The build number, third component of `10.0.19045`. */
function buildOf(cycle: Cycle): string | undefined {
  return cycle.latest?.name.split('.')[2];
}
