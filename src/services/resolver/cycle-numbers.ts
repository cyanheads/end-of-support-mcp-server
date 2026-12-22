/**
 * @fileoverview The numbers a cycle goes by, and whether two numbers count on the same scale. SQL
 * Server 16.0 is also 2022, and Office 365 is no year.
 * @module services/resolver/cycle-numbers
 */

import type { Cycle } from '@/services/snapshot/snapshot-types.js';
import { numericParts } from './normalize.js';

/** The numbers in a cycle's name and label: `6000.0` and `6.0` for Unity. */
export function listNumbers(cycle: Cycle): number[][] {
  return [...cycle.keys.words].filter((word) => /^\d+(?:\.\d+)*$/.test(word)).map(numericParts);
}

/** Whether both numbers are years, or neither is. */
export function sharesScale([a = 0]: readonly number[], [b = 0]: readonly number[]): boolean {
  return isYear(a) === isYear(b);
}

function isYear(major: number): boolean {
  return major >= 1900 && major < 2100;
}
