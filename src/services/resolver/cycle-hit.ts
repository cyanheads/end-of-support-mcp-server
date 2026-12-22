/**
 * @fileoverview Constructors for cycle hits.
 * @module services/resolver/cycle-hit
 */

import type { Cycle } from '@/services/snapshot/snapshot-types.js';
import type { CycleHit, MatchedBy } from './resolver-types.js';

/** A hit on one cycle. */
export function matched(
  cycle: Cycle,
  by: MatchedBy,
  alternatives: readonly Cycle[] = [],
): CycleHit {
  return { kind: 'matched', cycle, by, alternatives };
}

/** An answer that stays open between cycles, even when only one is left to offer. */
export function oneOf(cycles: readonly Cycle[]): CycleHit {
  return cycles.length > 0 ? { kind: 'ambiguous', cycles } : { kind: 'none', nearest: [] };
}

/** A hit on whatever is left of a selection: one cycle matches, several are ambiguous. */
export function fromCandidates(cycles: readonly Cycle[], by: MatchedBy): CycleHit {
  const [first, ...rest] = cycles;
  return first && rest.length === 0 ? matched(first, by) : oneOf(cycles);
}

/** Whether the text means at least one cycle. */
export function findsCycle(hit: CycleHit): boolean {
  return hit.kind === 'matched' || hit.kind === 'ambiguous';
}

/** The cycles a hit covers. */
export function cyclesOf(hit: CycleHit): readonly Cycle[] {
  if (hit.kind === 'matched') return [hit.cycle];
  return hit.kind === 'ambiguous' ? hit.cycles : [];
}
