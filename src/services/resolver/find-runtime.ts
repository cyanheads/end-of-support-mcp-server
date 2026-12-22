/**
 * @fileoverview Finds a runtime of AWS Lambda, whose cycles are named after a language and its version:
 * `python3.9`, `nodejs18.x`, `java8.al2`.
 * @module services/resolver/find-runtime
 */

import type { Cycle, Product } from '@/services/snapshot/snapshot-types.js';
import { fromCandidates, matched, oneOf } from './cycle-hit.js';
import { compareNumbers, numericParts, startsWithNumbers } from './normalize.js';
import type { CycleHit } from './resolver-types.js';

const CYCLE_NAME =
  /^(?<language>[a-z]+?)(?:core)?(?<number>\d+(?:\.\d+)*)(?:\.(?:x|(?<system>al\d+)))?(?:-edge)?$/;

/** The languages by the words that name them in a text. */
const LANGUAGE =
  /(?<![a-z])(?:(?<nodejs>node(?:\.?js)?)|(?<python>python)|(?<java>java)|(?<ruby>ruby)|(?<dotnet>dotnet(?:core)?|\.net(?: ?core)?)|(?<go>go))(?![a-z])/;

interface Runtime {
  readonly cycle: Cycle;
  readonly numbers: readonly number[];
  /** The Amazon Linux it is built on, when the name or label says: `al2`, and `al1` for `java8`. */
  readonly system: string | undefined;
}

/**
 * Finds the runtime for a language and version. Undefined when the text names no language. `text`
 * must be folded.
 */
export function findRuntime(product: Product, text: string): CycleHit | undefined {
  const system = /(?<![a-z\d])al\d+\b/.exec(text)?.[0];
  if (/\bprovided\b/.test(text)) {
    return fromCandidates(
      product.cycles.filter(({ name }) => name === `provided.${system}`),
      'version',
    );
  }
  const named = LANGUAGE.exec(text);
  const language = Object.entries(named?.groups ?? {}).find(([, word]) => word)?.[0];
  if (!named || !language) return;
  const runtimes = listRuntimes(product, language);
  const number = /\d+(?:\.\d+)*/.exec(text.slice(named.index + named[0].length))?.[0];
  if (number === undefined) return oneOf(runtimes.map(({ cycle }) => cycle));
  const written = runtimes.find(({ cycle }) => text.split(' ').includes(cycle.name));
  return findByNumber(runtimes, readNumber(language, number), system ?? written?.system);
}

function listRuntimes(product: Product, language: string): Runtime[] {
  return product.cycles.flatMap((cycle) => {
    const groups = CYCLE_NAME.exec(cycle.name)?.groups;
    if (groups?.language !== language || !groups.number) return [];
    const system = groups.system ?? /\((al\d+)\)/i.exec(cycle.label)?.[1]?.toLowerCase();
    return [{ cycle, numbers: numericParts(groups.number), system }];
  });
}

/** Java 8 is also 1.8. */
function readNumber(language: string, number: string): readonly number[] {
  const numbers = numericParts(number);
  return language === 'java' && numbers[0] === 1 && numbers.length > 1 ? numbers.slice(1) : numbers;
}

function findByNumber(
  runtimes: readonly Runtime[],
  numbers: readonly number[],
  system: string | undefined,
): CycleHit {
  const same = runtimes.filter((runtime) => covers(runtime, numbers));
  const [chosen] = same.filter((runtime) => runtime.system === system);
  if (chosen) {
    const others = same.filter((runtime) => runtime !== chosen && system === undefined);
    return matched(
      chosen.cycle,
      'version',
      others.map(({ cycle }) => cycle),
    );
  }
  // Every runtime for Java 8 is named with its system, so the number alone means none of them.
  if (same.length > 1) return oneOf(same.map(({ cycle }) => cycle));
  const finer = runtimes.filter((runtime) => startsWithNumbers(runtime.numbers, numbers));
  if (finer.length > 0) {
    const [only, ...rest] = finer;
    const addsZeros = only?.numbers.slice(numbers.length).every((part) => part === 0);
    const cycles = finer.map(({ cycle }) => cycle);
    return rest.length === 0 && addsZeros ? fromCandidates(cycles, 'version') : oneOf(cycles);
  }

  const ordered = runtimes.toSorted((a, b) => compareNumbers(a.numbers, b.numbers));
  const above = ordered.find((runtime) => compareNumbers(runtime.numbers, numbers) > 0);
  const below = ordered.findLast((runtime) => compareNumbers(runtime.numbers, numbers) < 0);
  return {
    kind: 'none',
    nearest: [above, below].flatMap((runtime) => (runtime ? [runtime.cycle] : [])),
  };
}

/**
 * Whether a version belongs to a runtime. Go functions moved from `go1.x` to the custom runtime, so a
 * Go version tells neither. An image tag has the date of its build after the version.
 */
function covers({ cycle, numbers: own }: Runtime, numbers: readonly number[]): boolean {
  const [next = 0] = numbers.slice(own.length);
  const isGoVersion = cycle.name.startsWith('go') && next > 0 && next < 2000;
  return startsWithNumbers(numbers, own) && !isGoVersion;
}
