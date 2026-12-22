/**
 * @fileoverview The numbers a cycle goes by, and whether two numbers count on the same scale. SQL
 * Server 16.0 is also 2022, and Office 365 is no year.
 * @module services/resolver/cycle-numbers
 */

import type { Cycle } from '@/services/snapshot/snapshot-types.js';
import { compareNumbers, isDottedNumber, numericParts } from './normalize.js';

/** The numbers in a cycle's name and label: `6000.0` and `6.0` for Unity. */
export function listNumbers(cycle: Cycle): number[][] {
  return [...cycle.keys.words].filter(isDottedNumber).map(numericParts);
}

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
