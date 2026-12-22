/**
 * @fileoverview Whether two numbers count on the same scale, and the cycles nearest to a number. SQL
 * Server 16.0 is also 2022, and Office 365 is no year.
 * @module services/resolver/cycle-numbers
 */

import type { Cycle } from '@/services/snapshot/snapshot-types.js';
import { compareNumbers } from './normalize.js';

/** Whether both numbers are years, or neither is. */
export function sharesScale([a = 0]: readonly number[], [b = 0]: readonly number[]): boolean {
  return isYear(a) === isYear(b);
}

/** The closest cycle above a number and the closest below it, of cycles placed by their numbers. */
export function nearestCycles(
  placed: readonly { readonly cycle: Cycle; readonly numbers: readonly number[] }[],
  numbers: readonly number[],
): Cycle[] {
  const ordered = placed.toSorted((a, b) => compareNumbers(a.numbers, b.numbers));
  const above = ordered.find((other) => compareNumbers(other.numbers, numbers) > 0);
  const below = ordered.findLast((other) => compareNumbers(other.numbers, numbers) < 0);
  return [above, below].flatMap((other) => (other ? [other.cycle] : []));
}

function isYear(major: number): boolean {
  return major >= 1900 && major < 2100;
}
