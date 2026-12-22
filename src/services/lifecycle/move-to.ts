/**
 * @fileoverview Picks what to move to from a cycle: the newest supported release on the same track,
 * and the replacement a provider names for an AI model.
 * @module services/lifecycle/move-to
 */

import { compact, compareNumbers, numericParts } from '@/services/resolver/normalize.js';
import type { Cycle, Product } from '@/services/snapshot/snapshot-types.js';
import type { PhaseEnd } from './phase-ends.js';
import { isLongTerm, listSupported, readSupport } from './support-status.js';

/** Upgrade targets. Each is absent when there is none to name. */
export interface MoveTo {
  readonly newest?: Cycle;
  readonly newestLts?: Cycle;
  readonly replacement?: Replacement;
}

/** The replacement the source records for an AI model. */
export interface Replacement {
  /** The named models the product lists as cycles of their own, in the order the text names them. */
  readonly cycles: readonly Cycle[];
  /** The source's text, which may name two models or add a condition. */
  readonly text: string;
}

/**
 * Products whose cycles run in parallel lines that do not replace each other. The matched groups name
 * the line: a Lambda function on Node.js does not move to the newest Python runtime.
 */
const TRACKS: ReadonlyMap<string, RegExp> = new Map([
  ['aws-lambda', /^(dotnet|[a-z]+)/],
  ['cortex-xdr', /(-ce)?$/],
  ['github-actions-runner-images', /^([a-z]+).*?(-arm64)?$/],
  ['internet-explorer', /^\d+(-.*)?$/],
  ['linuxmint', /^([a-z]*)/],
  ['nvidia', /-(linux|windows)$/],
]);

/** Finds what to move to from a cycle. A device is never told to become another device. */
export function findMoveTo(product: Product, cycle: Cycle, checkedOn: string): MoveTo {
  if (product.category === 'device') return {};
  if (product.hasModels) {
    const replacement = readReplacement(product, cycle);
    return replacement ? { replacement } : {};
  }

  const onTrack = listOnTrack(product, cycle, listSupported(product, checkedOn));
  const newest = onTrack[0];
  const longTerm = onTrack.find((other) => isLongTerm(other, checkedOn));
  return {
    ...(newest && newest !== cycle && { newest }),
    // An older long-term release would be a step back.
    ...(longTerm &&
      longTerm !== cycle &&
      longTerm.releaseDate >= cycle.releaseDate && { newestLts: longTerm }),
  };
}

/**
 * Finds the one release to plan for when a support phase ends: the newest that came out later and is
 * supported longer, and for a long-term release the newest such long-term one. For an AI model it is
 * the first replacement the product lists. Undefined when nothing is known to outlast the phase.
 */
export function findRenewalTarget(
  { cycle, date, phase, product, support }: PhaseEnd,
  checkedOn: string,
): Cycle | undefined {
  if (product.category === 'device') return;
  if (product.hasModels) return readReplacement(product, cycle)?.cycles[0];

  // Whoever stays until extended support ends can use the extended support of the next release too.
  const isExtended = phase.phase === 'extended';
  const end = isExtended ? date : support.standard.until;
  const isOver = isExtended ? date < checkedOn : support.standard.state === 'over';
  const isLasting = (other: Cycle) => {
    // Whatever is supported today outlasts what is over.
    if (isOver) return true;
    const { phases, standard } = readSupport(product, other, checkedOn);
    const extended = phases.find((one) => one.phase === 'extended' && one.state !== 'not_offered');
    const otherEnd = (isExtended && extended ? extended : standard).until;
    // A date nobody published is a reason to pass a release over only when long-term support is lost.
    return end === null || otherEnd === null
      ? !isLongTerm(cycle, checkedOn) || isLongTerm(other, checkedOn)
      : otherEnd > end;
  };
  const lasting = listOnTrack(product, cycle, listSupported(product, checkedOn)).filter(
    (other) => other !== cycle && other.releaseDate >= cycle.releaseDate && isLasting(other),
  );
  const longTerm = isLongTerm(cycle, checkedOn)
    ? lasting.find((other) => isLongTerm(other, checkedOn))
    : undefined;
  return longTerm ?? lasting[0];
}

/**
 * Keeps the cycles on the track of the given one, newest first. On a parallel line the highest version
 * is the newest, and a lower one never a target: Lambda added Java 17 on a new base after Java 25.
 */
function listOnTrack(product: Product, cycle: Cycle, others: readonly Cycle[]): readonly Cycle[] {
  if (product.name === 'windows') {
    return others.filter((other) => windowsTrack(other) === windowsTrack(cycle));
  }
  const track = TRACKS.get(product.name);
  if (!track) return others;
  return others
    .filter((other) => sameTrack(track, cycle, other) && compareCycles(other, cycle) >= 0)
    .toSorted((a, b) => compareCycles(b, a));
}

/** Home and Pro, Enterprise, long-term servicing, and IoT devices are each serviced on their own. */
function windowsTrack({ name }: Cycle): 'enterprise' | 'general' | 'iot' | 'ltsc' {
  const parts = name.split('-');
  if (parts.includes('iot')) return 'iot';
  if (parts.includes('lts')) return 'ltsc';
  return parts.includes('e') ? 'enterprise' : 'general';
}

function sameTrack(track: RegExp, cycle: Cycle, other: Cycle): boolean {
  const lineOf = ({ name }: Cycle) => track.exec(name)?.slice(1).join() ?? '';
  return lineOf(cycle) === lineOf(other);
}

/** Compares the versions two cycles are named after. */
function compareCycles(a: Cycle, b: Cycle): number {
  const numbersOf = ({ name }: Cycle) => numericParts(/\d+(?:\.\d+)*/.exec(name)?.[0] ?? '0');
  return compareNumbers(numbersOf(a), numbersOf(b));
}

/** Reads the replacement of an AI model. `N/A` and a lone dash mean none. */
function readReplacement(product: Product, cycle: Cycle): Replacement | undefined {
  const text = cycle.custom?.recommendedReplacement ?? '';
  if (!/[\p{L}\p{N}]/u.test(text) || /^n\/a$/i.test(text.trim())) return;
  const named = text
    .split(/\s+/)
    .map(compact)
    .flatMap(
      (name) =>
        product.cycles.find(
          ({ keys }) => name === keys.name || name === keys.label || keys.aliases.includes(name),
        ) ?? [],
    );
  return { text, cycles: [...new Set(named)].filter((other) => other !== cycle) };
}
