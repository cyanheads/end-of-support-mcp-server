/**
 * @fileoverview Lists the dates on which support phases end, across the cycles in a scope.
 * @module services/lifecycle/phase-ends
 */

import type { Cycle, Product } from '@/services/snapshot/snapshot-types.js';
import {
  type CycleSupport,
  daysBetween,
  type Phase,
  type PhaseSupport,
  readSupport,
} from './support-status.js';

/** A first and a last day, both included, `YYYY-MM-DD`. */
export interface DateWindow {
  readonly from: string;
  readonly to: string;
}

/** The end of one phase of one cycle. */
export interface PhaseEnd {
  readonly cycle: Cycle;
  /** Last supported day, `YYYY-MM-DD`. */
  readonly date: string;
  readonly phase: PhaseSupport;
  readonly product: Product;
  readonly support: CycleSupport;
}

/** The ends of the phases asked for, and the cycles that cannot be placed on a calendar. */
export interface PhaseEnds {
  /** Every dated end, soonest first, then by product, cycle, and phase as the scope lists them. */
  readonly ends: readonly PhaseEnd[];
  /** Cycles with one of the phases in effect or upcoming and no end date, by product. */
  readonly undated: ReadonlyMap<Product, readonly Cycle[]>;
}

/** Lists the ends of the given phases for every cycle in scope. */
export function listPhaseEnds(
  scope: ReadonlyMap<Product, readonly Cycle[]>,
  phases: readonly Phase[],
  checkedOn: string,
): PhaseEnds {
  const ends: PhaseEnd[] = [];
  const undated = new Map<Product, Cycle[]>();
  for (const [product, cycles] of scope) {
    const open: Cycle[] = [];
    for (const cycle of cycles) {
      const support = readSupport(product, cycle, checkedOn);
      const wanted = support.phases.filter(({ phase }) => phases.includes(phase));
      for (const phase of wanted) {
        if (phase.until === null) continue;
        ends.push({ product, cycle, phase, support, date: phase.until });
      }
      if (wanted.some(({ dateStatus }) => dateStatus === 'not_published')) {
        open.push(cycle);
      }
    }
    if (open.length > 0) undated.set(product, open);
  }
  // Sorting is stable, so ends on one day keep the order of the scope.
  return { ends: ends.toSorted((a, b) => compareDates(a.date, b.date)), undated };
}

/** Whether a day is in a window. */
export function isWithin({ from, to }: DateWindow, date: string): boolean {
  return from <= date && date <= to;
}

/** The end closest to a window that holds none. Of two at the same distance, the later one. */
export function findNearestEnd(
  ends: readonly PhaseEnd[],
  { from, to }: DateWindow,
): PhaseEnd | undefined {
  const before = ends.findLast(({ date }) => date < from);
  const after = ends.find(({ date }) => date > to);
  if (!before || !after) return before ?? after;
  return daysBetween(before.date, from) < daysBetween(to, after.date) ? before : after;
}

function compareDates(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}
