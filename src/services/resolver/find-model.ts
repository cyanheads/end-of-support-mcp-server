/**
 * @fileoverview Finds a device or AI model by the words of its name. Every word of the input has to
 * be in the model's name, and every word of the name the input left out counts against a match.
 * @module services/resolver/find-model
 */

import type { Cycle, Product, SnapshotIndex } from '@/services/snapshot/snapshot-types.js';
import { matched } from './cycle-hit.js';
import { compact, modelTokens } from './normalize.js';
import { MODEL_NOISE, NETWORK_WORDS } from './resolver-tables.js';
import type { CycleHit } from './resolver-types.js';

/** With more unsaid words than this, a model is only a guess. */
const MAX_LEFTOVERS = 2;

/** A bare name with this many numbered siblings (`Surface Pro`, `Pro 2`, `Pro 3`) means any of them. */
const MIN_NUMBERED_SIBLINGS = 3;

/** Longest run of words joined to one, as `z fold 4` in `zfold4`. */
const MAX_JOINED_TOKENS = 3;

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

/** Finds the model a text means within one product. */
export function findModel(product: Product, text: string): CycleHit {
  if (isCloudModelId(text)) return { kind: 'none', nearest: [] };
  const name = withoutSpecifications(product, text);
  const exact = findByFullName(product, name);
  const tokens = modelTokens(name).filter((token) => !MODEL_NOISE.has(token));
  const wanted = tokens.filter((token) => !NETWORK_WORDS.has(token));

  if (wanted.every((token) => product.terms.family.has(token))) {
    return exact ? matched(exact, 'model') : { kind: 'version_needed' };
  }

  const spoken = new Set(modelTokens(name));
  const candidates = product.cycles
    .map((cycle) => compareModel(product, cycle, wanted, spoken))
    .filter((candidate) => candidate !== undefined)
    .toSorted((a, b) => a.leftovers - b.leftovers);

  if (exact) {
    const siblings = findNumberedSiblings(product, exact);
    return siblings.length >= MIN_NUMBERED_SIBLINGS
      ? { kind: 'ambiguous', cycles: [...siblings, exact] }
      : matched(exact, 'model');
  }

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
  const tokens = modelTokens(text);
  const isBranded = (product: Product) => tokens.some((token) => product.terms.family.has(token));
  const hits = index.products
    .filter((product) => product.hasModels && (product.category !== 'device' || isBranded(product)))
    .map((product) => ({ product, hit: findModel(product, text) }));
  const branded = hits.filter(
    ({ product }) => isBranded(product) || findByFullName(product, text) !== undefined,
  );
  const productsWith = (kind: CycleHit['kind']) =>
    branded.filter(({ hit }) => hit.kind === kind).map(({ product }) => product);

  const complete = branded.flatMap(({ hit, product }) =>
    hit.kind === 'matched' ? [{ product, unsaid: countUnsaid(hit.cycle, tokens) }] : [],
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
    const ofType = brands.filter((product) => isOfNamedType(product, tokens));
    return { kind: 'products', namesModel: false, products: ofType.length > 0 ? ofType : brands };
  }
  return {
    kind: 'none',
    closest: hits.filter(({ hit }) => hit.kind === 'matched').map(({ product }) => product),
  };
}

/** Removes an article, sizes, and Apple's `A2650`-style numbers, or an AI model's `latest`. */
function withoutSpecifications(product: Product, text: string): string {
  if (product.category === 'device') {
    return text
      .trim()
      .replace(/^(?:an?|my|the) /i, '')
      .replace(/(?<!\w)\d+ ?(?:gb|tb|mm)\b/gi, ' ')
      .replace(/\bA\d{4}\b/g, ' ');
  }
  const key = compact(text);
  return product.cycles.some((cycle) => cycle.keys.name === key)
    ? text
    : text.replace(/[- ]latest$/i, '');
}

/** The cycle whose name, or else whose listed alias, is the whole text. */
function findByFullName(product: Product, text: string): Cycle | undefined {
  const key = compact(text);
  const own = product.terms.names.find((name) => key.startsWith(name) && key.length > name.length);
  const keys = own ? [key, key.slice(own.length)] : [key];
  const byName = product.cycles.find((cycle) => keys.includes(cycle.keys.name));
  if (byName) return byName;
  const byAlias = product.cycles.filter((cycle) =>
    cycle.keys.aliases.some((alias) => keys.includes(alias)),
  );
  return byAlias.length === 1 ? byAlias[0] : undefined;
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
 * Compares the input with one model, or returns undefined when a word of the input is not in it.
 * `wanted` are the words that can tell models apart, and `spoken` all of them.
 */
function compareModel(
  product: Product,
  cycle: Cycle,
  wanted: readonly string[],
  spoken: ReadonlySet<string>,
): Candidate | undefined {
  const { labelTokens, nameTokens } = cycle.keys;
  const said = new Set<string>();
  let usesYear = false;
  for (let i = 0; i < wanted.length; ) {
    const token = wanted[i] ?? '';
    const run = findRun(wanted, i, nameTokens) ?? findRun(wanted, i, labelTokens);
    if (run) {
      for (const part of run.parts) said.add(part);
      i += run.length;
      continue;
    }
    // Apple and others tell generations apart by year in speech, and by number in the name.
    const isReleaseYear = /^20\d\d$/.test(token) && cycle.releaseDate.startsWith(token);
    if (isReleaseYear && !product.terms.namesYears) usesYear = true;
    else if (!product.terms.family.has(token)) return;
    i++;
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
    networkMismatch: ownNetwork.symmetricDifference(NETWORK_WORDS.intersection(spoken)).size,
  };
}

/**
 * Finds input words, starting at one position, that say the same as consecutive words of the name,
 * however either side is spaced: `z flip 5` and `z flip5`, `s20fe` and `s20 fe`.
 */
function findRun(
  wanted: readonly string[],
  start: number,
  tokens: readonly string[],
): { length: number; parts: readonly string[] } | undefined {
  let input = '';
  for (let length = 1; length <= MAX_JOINED_TOKENS && start + length <= wanted.length; length++) {
    const next = wanted[start + length - 1] ?? '';
    if (joinsNumbers(input, next)) return;
    input += next;
    for (let from = 0; from < tokens.length; from++) {
      let name = '';
      for (let to = from; to < tokens.length && name.length < input.length; to++) {
        const part = tokens[to] ?? '';
        if (joinsNumbers(name, part)) break;
        name += part;
        if (name === input) return { length, parts: tokens.slice(from, to + 1) };
      }
    }
  }
  return;
}

/** Two numbers never run together: `11` and `2` are not `1` and `12`. */
function joinsNumbers(before: string, after: string): boolean {
  return /\d$/.test(before) && /^\d/.test(after);
}

/** Words of the model's label that the input did not say, spelling differences aside. */
function countUnsaid(cycle: Cycle, tokens: readonly string[]): number {
  const text = tokens.join('');
  return cycle.keys.labelTokens.filter(
    (token) => !text.includes(token) && !NETWORK_WORDS.has(token) && !MODEL_NOISE.has(token),
  ).length;
}

/** Whether the text names the kind of device: `Samsung phone`, `Apple watch`. */
function isOfNamedType(product: Product, tokens: readonly string[]): boolean {
  return tokens.some(
    (token) =>
      product.tags.includes(token) ||
      (/^(?:phone|smartphone|mobile)$/.test(token) && product.tags.includes('mobile-phone')),
  );
}
