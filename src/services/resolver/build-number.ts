/**
 * @fileoverview Builds of the products that are looked up by them, and the cycles they belong to. A
 * build tells more than the name of a cycle does, and it is only ever compared with other builds.
 * @module services/resolver/build-number
 */

import type { Cycle, Product } from '@/services/snapshot/snapshot-types.js';
import { sharesScale } from './cycle-numbers.js';
import { compareNumbers, numericParts, startsWithNumbers } from './normalize.js';
import { BRANCH_NUMBERED, BUILD_NUMBERED, FIRST_BUILDS } from './resolver-tables.js';

/** Microsoft's server builds share a branch when their first two components agree. */
export const BRANCH_COMPONENTS = 2;

/** Builds that agree this far are the same update with other security fixes. */
const UPDATE_COMPONENTS = 3;

/** Whether a number is a build, or at least a branch of them, and not the year of a release. */
export function isBuild(product: Product, numbers: readonly number[]): boolean {
  return BUILD_NUMBERED.has(product.name) && numbers.length >= BRANCH_COMPONENTS;
}

/**
 * Whether two cycles are one release under two names. Windows Server 2019 is version 1809, which the
 * source also lists by itself. Two numbers of one kind are two releases, whatever build they end with.
 */
export function isSameRelease(a: Cycle, b: Cycle): boolean {
  const isOneBuild = a.latest !== null && a.latest.name === b.latest?.name;
  return isOneBuild && !sharesScale(a.keys.numbers ?? [], b.keys.numbers ?? []);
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
 * The cycle a build belongs to: the one with the lowest newest build at or above it in the same branch,
 * or the one before that when its builds began later. A build above all of them has to be of the newest
 * update recorded.
 */
export function findBuildCycle(
  { name }: Product,
  cycles: readonly Cycle[],
  numbers: readonly number[],
  branchComponents: number,
): Cycle | undefined {
  const branch = cyclesInBranch(cycles, numbers.slice(0, branchComponents));
  const at = branch.findIndex(({ build }) => compareNumbers(build, numbers) >= 0);
  const closest = branch[at];
  if (!closest) {
    const newest = branch.at(-1);
    const isSameUpdate =
      newest && startsWithNumbers(numbers, newest.build.slice(0, UPDATE_COMPONENTS));
    return isSameUpdate ? newest.cycle : undefined;
  }
  const first = FIRST_BUILDS.get(name)?.get(closest.cycle.name);
  return first && compareNumbers(numbers, first) < 0 ? branch[at - 1]?.cycle : closest.cycle;
}

/**
 * The branch a Windows driver belongs to: the highest number at or below its first component. One past
 * the newest driver of that branch is of a branch the source lacks: 441.66 is R440, and not R418.
 */
export function findDriverCycle(
  { cycles, name }: Product,
  [major = 0]: readonly number[],
): Cycle | undefined {
  if (!BRANCH_NUMBERED.has(name)) return;
  const branch = Math.max(
    ...cycles.map(({ keys }) => keys.numbers?.[0] ?? 0).filter((number) => number <= major),
  );
  return cycles.find(
    (cycle) =>
      cycle.keys.numbers?.[0] === branch &&
      cycle.keys.suffix.includes('windows') &&
      major <= (newestPatch(cycle)[0] ?? 0),
  );
}

/**
 * The number of a cycle's newest patch, without what follows it: `15.0.4520.7 CU32+GDR`. Empty when
 * the source records none.
 */
export function newestPatch(cycle: Cycle): readonly number[] {
  const [number] = /^[\d.]*\d/.exec(cycle.latest?.name ?? '') ?? [];
  return number === undefined ? [] : numericParts(number);
}
