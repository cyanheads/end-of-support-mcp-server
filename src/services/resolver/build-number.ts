/**
 * @fileoverview Builds of the products that are looked up by them. A build tells more than the name
 * of a cycle does, and it is only ever compared with other builds.
 * @module services/resolver/build-number
 */

import type { Cycle, Product } from '@/services/snapshot/snapshot-types.js';
import { compareNumbers, numericParts, startsWithNumbers } from './normalize.js';
import { BUILD_NUMBERED } from './resolver-tables.js';

/** SQL Server and Exchange builds share a branch when their first two components agree. */
export const BRANCH_COMPONENTS = 2;

/** Whether a number is a build, or at least a branch of them, and not the year of a release. */
export function isBuild(product: Product, numbers: readonly number[]): boolean {
  return BUILD_NUMBERED.has(product.name) && numbers.length >= BRANCH_COMPONENTS;
}

/** The cycles whose newest build begins with `branch`, oldest build first. */
export function cyclesInBranch(
  cycles: readonly Cycle[],
  branch: readonly number[],
): { readonly build: readonly number[]; readonly cycle: Cycle }[] {
  return cycles
    .map((cycle) => ({ build: newestPatch(cycle), cycle }))
    .filter(({ build }) => build.length > BRANCH_COMPONENTS && startsWithNumbers(build, branch))
    .toSorted((a, b) => compareNumbers(a.build, b.build));
}

/**
 * The number of a cycle's newest patch, without what follows it: `15.0.4520.7 CU32+GDR`. Empty when
 * the source records none.
 */
export function newestPatch(cycle: Cycle): readonly number[] {
  const [number] = /^[\d.]*\d/.exec(cycle.latest?.name ?? '') ?? [];
  return number === undefined ? [] : numericParts(number);
}
