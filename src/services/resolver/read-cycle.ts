/**
 * @fileoverview Reads the version text beside a product's name and the caller's own version field as
 * one. Each field is also read alone, so that two fields that contradict each other are never
 * answered with the release of one of them.
 * @module services/resolver/read-cycle
 */

import type { Cycle, Product, SnapshotIndex } from '@/services/snapshot/snapshot-types.js';
import { BRANCH_COMPONENTS, cyclesInBranch, isBuild, newestPatch } from './build-number.js';
import { cyclesOf, findsCycle, fromCandidates, oneOf } from './cycle-hit.js';
import { sharesScale } from './cycle-numbers.js';
import { findCycleIn } from './find-cycle.js';
import {
  compareNumbers,
  contract,
  joinText,
  numericParts,
  startsWithNumbers,
} from './normalize.js';
import { SEPARATE_MAC_EDITIONS, WINDOWS_FAMILY } from './resolver-tables.js';
import type { CycleHit } from './resolver-types.js';
import { VersionText } from './spelled-text.js';

/** Sign or spoken range bound confirming that two intersecting fields still describe a range. */
const RANGE_BOUND =
  /[<>~^≥≤≠+]|!=|\b(?:or|to|through|between|minimum|min|maximum|max|at least|at most|up to|from|since|above|below|before|under|prior to|than)\b/i;

/**
 * Finds the cycle both fields mean. When they name different cycles, the answer covers both and never
 * picks one: `iPhone 12` with version `17` is not an iPhone 17. The same goes for a field that is
 * another version of the product, one no cycle has: `PostgreSQL 14` with `99`.
 */
export function readCycle(
  index: SnapshotIndex,
  product: Product,
  phrase: string,
  version: string,
): CycleHit {
  return readFields(index, product, toFields(phrase, version));
}

/**
 * Reads both fields for each of several products, as {@link readCycle} does for one. The texts are
 * taken apart once for all of them.
 */
export function readCycles(
  index: SnapshotIndex,
  products: readonly Product[],
  phrase: string,
  version: string,
): { readonly hit: CycleHit; readonly product: Product }[] {
  const fields = toFields(phrase, version);
  return products.map((product) => ({ product, hit: readFields(index, product, fields) }));
}

/** The two fields, alone and together. */
interface Fields {
  readonly both: VersionText;
  readonly phrase: VersionText;
  readonly version: VersionText;
}

function toFields(phrase: string, version: string): Fields {
  return {
    both: new VersionText(joinText(phrase, version)),
    phrase: new VersionText(phrase),
    version: new VersionText(version),
  };
}

function readFields(index: SnapshotIndex, product: Product, fields: Fields): CycleHit {
  const { both } = fields;
  const [phrase, version] = [fields.phrase.text, fields.version.text];
  // Which edition a year belongs to takes both fields: `Office for Mac` with `2016`.
  if (SEPARATE_MAC_EDITIONS.has(product.name)) {
    const edition = findMacEdition(product, contract(both.text));
    if (edition) return edition;
  }
  const together = findCycleIn(index, product, both);
  if (together.kind === 'none' && together.unmatchedVersions) return together;
  // A model has to hold every word of both fields: `iPhone 12` with `Pro`.
  const isSettled = product.hasModels && together.kind === 'matched';
  if (phrase === '' || version === '' || isSettled) return together;

  const fromPhrase = findCycleIn(index, product, fields.phrase);
  const fromVersion = findCycleIn(index, product, fields.version);
  if (fromVersion.kind === 'none' && fromVersion.unmatchedVersions) return fromVersion;
  // An unreadable requirement cannot contradict an independently supplied exact version.
  if (fromPhrase.kind === 'none' && fromPhrase.unreadableRequirement)
    return fromVersion.kind === 'matched' && !fromVersion.isRange
      ? { ...fromVersion, exactText: fromVersion.exactText ?? version }
      : fromPhrase;
  if (fromVersion.kind === 'none' && fromVersion.unreadableRequirement)
    return fromPhrase.kind === 'matched' && !fromPhrase.isRange
      ? { ...fromPhrase, exactText: fromPhrase.exactText ?? phrase }
      : fromVersion;
  const named = cyclesOf(fromPhrase);
  const sent = cyclesOf(fromVersion);
  const either = [...new Set([...named, ...sent])];

  if (named.length > 0 && sent.length > 0) {
    const shared = either.filter(
      (cycle) => allows(fromPhrase, cycle) && allows(fromVersion, cycle),
    );
    if (shared.length === 0) return oneOf(either);
    // Combining two fields must not let the more precise end of a range win as an installed patch.
    const phraseIsRange = 'isRange' in fromPhrase && fromPhrase.isRange === true;
    const versionIsRange = 'isRange' in fromVersion && fromVersion.isRange === true;
    if (phraseIsRange || versionIsRange) {
      if (fromPhrase.kind === 'matched' && !phraseIsRange && shared.includes(fromPhrase.cycle))
        return { ...fromPhrase, exactText: fromPhrase.exactText ?? phrase };
      if (fromVersion.kind === 'matched' && !versionIsRange && shared.includes(fromVersion.cycle))
        return { ...fromVersion, exactText: fromVersion.exactText ?? version };
      if ((phraseIsRange && versionIsRange) || RANGE_BOUND.test(both.text)) {
        const hit = fromCandidates(shared, 'version');
        return hit.kind === 'matched' || hit.kind === 'ambiguous' ? { ...hit, isRange: true } : hit;
      }
    }
    const agreed = [together, fromVersion, fromPhrase].find(
      (hit) => hit.kind === 'matched' && shared.includes(hit.cycle),
    );
    if (agreed) return agreed;
    const narrowed = cyclesOf(together).filter((cycle) => shared.includes(cycle));
    return fromCandidates(narrowed.length > 0 ? narrowed : shared, 'version');
  }
  if (
    isOtherRelease(product, version, fromVersion, named) ||
    isOtherRelease(product, phrase, fromPhrase, sent)
  ) {
    return oneOf(either);
  }
  if (named.length > 0 && isSystemVersion(product, version, fromVersion)) return fromPhrase;
  if (together.kind === 'matched') return together;
  // Words without a number may only describe the product, so the version can stand alone.
  if (named.length === 0 && fromVersion.kind === 'matched' && !/\d/.test(phrase)) {
    return fromVersion;
  }
  // The phrase names a cycle, and the version is something else.
  return findsCycle(together) ? together : named.length > 0 ? oneOf(named) : together;
}

/**
 * Whether the version of a device is that of its system, as an inventory of phones lists it: `iOS 18`,
 * or `18.1`, which no model is called. A whole number may be another model, `17` beside `iPhone 12`.
 */
function isSystemVersion({ category }: Product, version: string, hit: CycleHit): boolean {
  if (category !== 'device' || hit.kind !== 'none') return false;
  return hit.elsewhere?.category === 'os' || /^v?\d+(?:\.\d+)+$/i.test(version.trim());
}

/** Whether a cycle fits the text of a hit: it is what the text names, or something more exact. */
function allows(hit: CycleHit, cycle: Cycle): boolean {
  return (
    cyclesOf(hit).includes(cycle) || (hit.kind === 'matched' && hit.alternatives.includes(cycle))
  );
}

/**
 * Whether a field that found nothing is still a release of the product, and so contradicts the cycles
 * the other field names. It is none when one of them has reached that number, as Protractor 5.0 ends
 * with `5.4.4`, or is a finer one, as Unity 6.0 is of `6`. A number on a scale that no cycle is named
 * on proves nothing: Office 2016 calls itself `16.0.5413`. The rules for Windows and for models already
 * account for every word.
 */
function isOtherRelease(
  product: Product,
  text: string,
  hit: CycleHit,
  others: readonly Cycle[],
): boolean {
  if (hit.kind !== 'none' || hit.elsewhere || others.length === 0) return false;
  if (product.hasModels || WINDOWS_FAMILY.has(product.name)) return false;
  const number = /^v?(\d+(?:\.\d+)*)$/i.exec(text)?.[1];
  if (number === undefined) return false;

  const numbers = numericParts(number);
  if (isBuild(product, numbers)) {
    const branch = cyclesInBranch(product.cycles, numbers.slice(0, BRANCH_COMPONENTS));
    return branch.length > 0
      ? !branch.some(({ cycle }) => others.includes(cycle))
      : others.every((cycle) => newestPatch(cycle)[0] !== numbers[0]);
  }
  const isKnown = others.some(
    (cycle) =>
      hasReached(cycle, numbers) ||
      cycle.keys.wordNumbers.some((own) => startsWithNumbers(own, numbers)),
  );
  return (
    !isKnown &&
    product.cycles.some(({ keys }) => keys.wordNumbers.some((own) => sharesScale(own, numbers)))
  );
}

/** Whether a number lies between that of the cycle and that of its newest patch. */
function hasReached(cycle: Cycle, numbers: readonly number[]): boolean {
  return (
    compareNumbers(cycle.keys.numbers ?? numbers, numbers) <= 0 &&
    compareNumbers(newestPatch(cycle), numbers) >= 0
  );
}

/* ---------- Mac editions ---------- */

/** A Mac's own system version, which is no version of the software: `for macOS 14`. */
const MAC_SYSTEM = /\b(?:mac ?os(?: x)?|os x)(?: \d\d?(?:\.\d+)*)?(?![\w.])/g;

/**
 * Office for Mac and Visual Studio for Mac are release lines of their own. Undefined when the text
 * does not name a Mac.
 */
function findMacEdition(product: Product, text: string): CycleHit | undefined {
  const own = text.replace(MAC_SYSTEM, 'mac');
  if (!/\b(?:imac|mac|macbook)\b/.test(own)) return;
  const editions = product.cycles.filter(({ keys }) => keys.words.has('mac'));
  const years = new Set(own.match(/\b20\d\d\b/g));
  if (years.size === 0) return fromCandidates(/\d/.test(own) ? [] : editions, 'edition');
  const named = editions.filter(({ name }) => years.has(name.slice(0, 4)));
  return named.length === years.size ? fromCandidates(named, 'edition') : oneOf(named);
}
