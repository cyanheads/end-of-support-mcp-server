/**
 * @fileoverview Finds a device or AI model by the words of its name. Every word of the input has to
 * be in the model's name, and every word of the name the input left out counts against a match.
 * @module services/resolver/find-model
 */

import type { Cycle, Product, SnapshotIndex } from '@/services/snapshot/snapshot-types.js';
import { matched } from './cycle-hit.js';
import { findLeadingAppleHardwareId } from './list-parts.js';
import { compact, joinedRuns, joinsNumbers, modelTokens } from './normalize.js';
import { DEVICE_ATTRIBUTES, MODEL_NOISE, NETWORK_WORDS } from './resolver-tables.js';
import type { CycleHit } from './resolver-types.js';

/** With more unsaid words than this, a model is only a guess. */
const MAX_LEFTOVERS = 2;

/** A bare name with this many numbered siblings (`Surface Pro`, `Pro 2`, `Pro 3`) means any of them. */
const MIN_NUMBERED_SIBLINGS = 3;

/** Longest run of words joined to one, as `z fold 4` in `zfold4`. */
const MAX_JOINED_TOKENS = 3;

const PHONE_WORDS = ['mobile', 'phone', 'smartphone'];

/** A model whose name holds every word of the input. */
interface Candidate {
  readonly cycle: Cycle;
  /** Whether the input says the whole name or label, and not only some of its words. */
  readonly isWrittenOut: boolean;
  /** Words of the name the input did not say. */
  readonly leftovers: number;
  /** Network words only one side has. */
  readonly networkMismatch: number;
}

/** What a search across every model product found. */
export type ModelSearch =
  | {
      readonly kind: 'products';
      readonly products: readonly Product[];
      /** False when the text is only a brand, so nothing in it narrows the model. */
      readonly namesModel: boolean;
    }
  | {
      readonly kind: 'none';
      /** Products with such a model, when the text does not name their brand. */
      readonly closest: readonly Product[];
    };

/**
 * Whether the text holds a model ID in the form of a cloud platform (`claude-3-5-sonnet@20240620`,
 * `anthropic.claude-3-haiku-20240307-v1:0`). Those platforms retire models on dates of their own.
 */
export function isCloudModelId(text: string): boolean {
  return /[a-z0-9]@\d/i.test(text) || /(?:^|[\s./:])(?:anthropic|openai)\.[a-z]/i.test(text);
}

/** A text as every model is compared with it. */
interface ModelText {
  readonly key: string;
  /** Network words among those spoken. */
  readonly networks: ReadonlySet<string>;
  /**
   * The word at a position of `wanted`, then joined to one word more each time: `z`, `zflip`,
   * `zflip5`. Positions with the same runs share one list.
   */
  readonly runsAt: (at: number) => readonly string[];
  readonly spoken: ReadonlySet<string>;
  readonly tokens: readonly string[];
  /** The words that can tell models apart, in order. */
  readonly wanted: readonly string[];
}

/** Finds the model a text means within one product. */
export function findModel(product: Product, text: string): CycleHit {
  const hardwareId = findLeadingAppleHardwareId(text);
  if (hardwareId) return { kind: 'none', nearest: [], hardwareId };
  if (isCloudModelId(text)) return { kind: 'none', nearest: [] };
  const name = product.category === 'device' ? withoutSizes(text) : withoutLatest(product, text);
  return matchModel(product, forProduct(product, readModelText(name)));
}

function readModelText(name: string): ModelText {
  const tokens = modelTokens(name);
  const wanted = tokens.filter((token) => !MODEL_NOISE.has(token) && !NETWORK_WORDS.has(token));
  return buildModelText(name, tokens, wanted);
}

function buildModelText(
  keySource: string,
  tokens: readonly string[],
  wanted: readonly string[],
): ModelText {
  const spoken = new Set(tokens);
  const runs: (readonly string[])[] = [];
  const shared = new Map<string, readonly string[]>();
  const runsAt = (at: number) => {
    const known = runs[at];
    if (known) return known;
    const own = joinedRuns(wanted, at, MAX_JOINED_TOKENS);
    const id = own.join(' ');
    const alike = shared.get(id) ?? own;
    shared.set(id, alike);
    runs[at] = alike;
    return alike;
  };
  const networks = NETWORK_WORDS.intersection(spoken);
  return { key: compact(keySource), networks, runsAt, spoken, tokens, wanted };
}

/**
 * Drops device color, material, and connection words absent from the product's own vocabulary,
 * keeping at least one non-family token so brand + color never turns into brand-only.
 */
function forProduct(product: Product, text: ModelText): ModelText {
  if (product.category !== 'device') return text;
  const isIgnored = (token: string) =>
    DEVICE_ATTRIBUTES.has(token) && !product.terms.vocabulary.has(token);
  if (!text.wanted.some(isIgnored)) return text;
  const wanted = text.wanted.filter((token) => !isIgnored(token));
  if (!wanted.some((token) => !product.terms.family.has(token))) return text;
  const tokens = text.tokens.filter((token) => !isIgnored(token));
  return buildModelText(tokens.join(' '), tokens, wanted);
}

function matchModel(product: Product, text: ModelText): CycleHit {
  const matches = findByFullName(product, text.key);
  if (matches.length > 1) return { kind: 'ambiguous', cycles: matches };
  const [exact] = matches;
  if (text.wanted.every((token) => product.terms.family.has(token))) {
    return exact ? matched(exact, 'model') : { kind: 'version_needed' };
  }
  if (exact) {
    const siblings = findNumberedSiblings(product, exact);
    return siblings.length >= MIN_NUMBERED_SIBLINGS
      ? { kind: 'ambiguous', cycles: [...siblings, exact] }
      : matched(exact, 'model');
  }

  const candidates = listHolding(product, text)
    .map((cycle) => compareModel(product, cycle, text))
    .filter((candidate) => candidate !== undefined)
    .toSorted((a, b) => a.leftovers - b.leftovers);
  const complete = candidates.filter((candidate) => candidate.leftovers === 0);
  const closest = Math.min(...complete.map((candidate) => candidate.networkMismatch));
  const [best, ...rest] = complete.filter((candidate) => candidate.networkMismatch === closest);
  if (best) {
    if (rest.length > 0) {
      return { kind: 'ambiguous', cycles: [best, ...rest].map(({ cycle }) => cycle) };
    }
    const others = candidates.filter((candidate) => candidate !== best);
    // `iPad (7th generation)` is one model, though its only telling word is in `iPad mini 7` too.
    return matched(best.cycle, 'model', best.isWrittenOut ? [] : others.map(({ cycle }) => cycle));
  }
  const near = candidates.filter((candidate) => candidate.leftovers <= MAX_LEFTOVERS);
  return near.length > 0
    ? { kind: 'ambiguous', cycles: near.map(({ cycle }) => cycle) }
    : { kind: 'none', nearest: [] };
}

/**
 * Searches every device and AI product. The text has to hold a brand or family word, since `Ultra` or
 * `Note 10` alone could be anyone's, or be the whole ID of an AI model. Among products with a match,
 * the one whose model leaves the fewest words unsaid wins: `Galaxy S7` is the phone, not the Tab S7.
 */
export function searchModels(index: SnapshotIndex, text: string): ModelSearch {
  if (findLeadingAppleHardwareId(text) || isCloudModelId(text))
    return { kind: 'none', closest: [] };
  // Most products read the same name from the text, so each name is taken apart once.
  const readings = new Map<string, ModelText>();
  const read = (name: string) => {
    const reading = readings.get(name) ?? readModelText(name);
    readings.set(name, reading);
    return reading;
  };
  const { key, spoken, tokens } = read(text);
  const isBranded = (product: Product) => !product.terms.family.isDisjointFrom(spoken);

  const device = withoutSizes(text);
  const deviceReading = read(device);
  const hasDeviceAttr = deviceReading.wanted.some((token) => DEVICE_ATTRIBUTES.has(token));
  const hits = index.products
    .filter((product) => product.hasModels && (product.category !== 'device' || isBranded(product)))
    .map((product) => {
      const reading =
        product.category === 'device'
          ? hasDeviceAttr
            ? forProduct(product, deviceReading)
            : deviceReading
          : read(withoutLatest(product, text));
      return { product, hit: matchModel(product, reading) };
    });
  const branded = hits.filter(
    ({ product }) => isBranded(product) || findByFullName(product, key).length > 0,
  );
  const productsWith = (kind: CycleHit['kind']) =>
    branded.filter(({ hit }) => hit.kind === kind).map(({ product }) => product);

  const said = tokens.join('');
  const complete = branded.flatMap(({ hit, product }) =>
    hit.kind === 'matched' ? [{ product, unsaid: countUnsaid(hit.cycle, said) }] : [],
  );
  if (complete.length > 0) {
    const fewest = Math.min(...complete.map(({ unsaid }) => unsaid));
    const products = complete.filter(({ unsaid }) => unsaid === fewest);
    return { kind: 'products', namesModel: true, products: products.map(({ product }) => product) };
  }
  const partial = productsWith('ambiguous');
  if (partial.length > 0) return { kind: 'products', namesModel: true, products: partial };

  const brands = productsWith('version_needed');
  if (brands.length > 0) {
    const ofType = brands.filter((product) => isOfNamedType(product, spoken));
    return { kind: 'products', namesModel: false, products: ofType.length > 0 ? ofType : brands };
  }
  return {
    kind: 'none',
    closest: hits.filter(({ hit }) => hit.kind === 'matched').map(({ product }) => product),
  };
}

/** Removes an article, sizes, and Apple's `A2650`-style numbers from the name of a device. */
function withoutSizes(text: string): string {
  return text
    .trim()
    .replace(/^(?:an?|my|the) /i, '')
    .replace(/(?<!\w)\d+ ?(?:gb|tb|mm)\b/gi, ' ')
    .replace(/\bA\d{4}\b/g, ' ');
}

/** Removes a final `latest` from the ID of an AI model, unless it is part of a model's own name. */
function withoutLatest(product: Product, text: string): string {
  const name = text.replace(/[- ]latest$/i, '');
  if (name === text) return text;
  const key = compact(text);
  return product.cycles.some((cycle) => cycle.keys.name === key) ? text : name;
}

/** A cycle's own name takes precedence even when another cycle lists it as an alias. */
function findByFullName(product: Product, key: string): readonly Cycle[] {
  const own = product.terms.names.find((name) => key.startsWith(name) && key.length > name.length);
  const keys = own ? [key, key.slice(own.length)] : [key];
  const byName = product.cycles.find((cycle) => keys.includes(cycle.keys.name));
  return byName ? [byName] : aliasOwners(product, keys);
}

/** Every model that lists a whole ID, in catalog order, once per cycle. */
export function aliasOwners(product: Product, keys: readonly string[]): readonly Cycle[] {
  if (!product.tags.includes('llm')) return [];
  return product.cycles.filter((cycle) => cycle.keys.aliases.some((alias) => keys.includes(alias)));
}

/** Models named like this one plus a number. Only device names are reused that way. */
function findNumberedSiblings(product: Product, cycle: Cycle): Cycle[] {
  if (product.category !== 'device' || /\d/.test(cycle.name)) return [];
  return product.cycles.filter(
    (other) =>
      other.name.startsWith(cycle.name) && /^-?\d/.test(other.name.slice(cycle.name.length)),
  );
}

/**
 * The models that can still hold every word, in upstream order. A word that is no brand word has to be
 * in the model, alone or joined to those beside it, so the word that is in the fewest models decides
 * which ones are compared. A word that is in none leaves none.
 */
function listHolding(product: Product, text: ModelText): readonly Cycle[] {
  const { family, modelRuns } = product.terms;
  const seen = new Set<string>();
  let fewest: ReadonlySet<Cycle> | undefined;
  for (const [at, token] of text.wanted.entries()) {
    if (family.has(token) || seen.has(token)) continue;
    seen.add(token);
    const released = countsAsYear(product, token)
      ? product.cycles.filter(({ releaseDate }) => releaseDate.startsWith(token))
      : [];
    const holding = new Set([
      ...listRunsAcross(text, at).flatMap((run) => modelRuns.get(run) ?? []),
      ...released,
    ]);
    if (holding.size === 0) return [];
    if (!fewest || holding.size < fewest.size) fewest = holding;
  }
  return product.cycles.filter((cycle) => fewest?.has(cycle) ?? true);
}

/** Every run that the word at a position is part of, with those that begin before it. */
function listRunsAcross({ runsAt }: ModelText, at: number): string[] {
  const across: string[] = [];
  for (let start = Math.max(0, at - MAX_JOINED_TOKENS + 1); start <= at; start++) {
    across.push(...runsAt(start).slice(at - start));
  }
  return across;
}

/**
 * Whether a word can be the year a model came out. Apple and others tell generations apart by it in
 * speech, and by number in the name.
 */
function countsAsYear({ terms }: Product, token: string): boolean {
  return !terms.namesYears && /^20\d\d$/.test(token);
}

/** Compares the input with one model, or returns undefined when a word of the input is not in it. */
function compareModel(
  product: Product,
  cycle: Cycle,
  { networks, runsAt, spoken, wanted }: ModelText,
): Candidate | undefined {
  const { labelTokens, nameTokens } = cycle.keys;
  const said = new Set<string>();
  // A text that repeats itself is looked for in the model once, and skipped by length after that.
  const lengths = new Map<readonly string[], number>();
  let usesYear = false;
  for (let at = 0; at < wanted.length; ) {
    const token = wanted[at] ?? '';
    const runs = runsAt(at);
    const known = lengths.get(runs);
    if (known !== undefined) {
      at += known;
      continue;
    }
    const run = findRun(runs, nameTokens) ?? findRun(runs, labelTokens);
    if (run) {
      for (const part of run.parts) said.add(part);
    } else if (countsAsYear(product, token) && cycle.releaseDate.startsWith(token)) {
      usesYear = true;
    } else if (!product.terms.family.has(token)) {
      return;
    }
    const length = run?.length ?? 1;
    lengths.set(runs, length);
    at += length;
  }

  const isExpected = (token: string) =>
    said.has(token) ||
    product.terms.family.has(token) ||
    NETWORK_WORDS.has(token) ||
    MODEL_NOISE.has(token) ||
    (usesYear && /^\d+$/.test(token)) ||
    // An AI model's snapshot date is part of its ID, not of its name.
    (product.category !== 'device' && /^20\d{6}$/.test(token));
  const leftovers = (tokens: readonly string[]) =>
    tokens.filter((token) => !isExpected(token)).length;

  const isWritten = (token: string) =>
    said.has(token) || spoken.has(token) || product.terms.family.has(token);
  const ownNetwork = NETWORK_WORDS.intersection(new Set([...nameTokens, ...labelTokens]));
  return {
    cycle,
    leftovers: Math.min(leftovers(nameTokens), leftovers(labelTokens)),
    isWrittenOut: nameTokens.every(isWritten) || labelTokens.every(isWritten),
    networkMismatch: ownNetwork.symmetricDifference(networks).size,
  };
}

/**
 * Finds the first run of input words that says the same as consecutive words of the name, however
 * either side is spaced: `z flip 5` and `z flip5`, `s20fe` and `s20 fe`.
 */
function findRun(
  runs: readonly string[],
  tokens: readonly string[],
): { length: number; parts: readonly string[] } | undefined {
  for (const [longer, input] of runs.entries()) {
    for (let from = 0; from < tokens.length; from++) {
      let name = '';
      for (let to = from; to < tokens.length && name.length < input.length; to++) {
        const part = tokens[to] ?? '';
        if (joinsNumbers(name, part)) break;
        name += part;
        if (name === input) return { length: longer + 1, parts: tokens.slice(from, to + 1) };
      }
    }
  }
  return;
}

/** Words of the model's label that the input, its words joined, did not say, spelling aside. */
function countUnsaid(cycle: Cycle, said: string): number {
  return cycle.keys.labelTokens.filter(
    (token) => !said.includes(token) && !NETWORK_WORDS.has(token) && !MODEL_NOISE.has(token),
  ).length;
}

/** Whether the text names the kind of device: `Samsung phone`, `Apple watch`. */
function isOfNamedType({ tags }: Product, spoken: ReadonlySet<string>): boolean {
  return (
    tags.some((tag) => spoken.has(tag)) ||
    (tags.includes('mobile-phone') && PHONE_WORDS.some((word) => spoken.has(word)))
  );
}
