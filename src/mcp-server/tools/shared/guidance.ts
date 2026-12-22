/**
 * @fileoverview The next step for every input without a single answer. Each text names the field to
 * send or the tool to call, so the caller never has to guess what a miss means.
 * @module mcp-server/tools/shared/guidance
 */

import { findVersionHint } from '@/services/lifecycle/product-notes.js';
import { hasStandardSupport, listSupported } from '@/services/lifecycle/support-status.js';
import { isCpe, isPurl } from '@/services/resolver/identifiers.js';
import { words } from '@/services/resolver/normalize.js';
import { JAVA_TAG } from '@/services/resolver/resolver-tables.js';
import type { Resolution } from '@/services/resolver/resolver-types.js';
import type { Cycle, Product } from '@/services/snapshot/snapshot-types.js';

/** A resolution that found no single cycle. */
export type OpenResolution = Exclude<Resolution, { outcome: 'matched' }>;
type Outcome<Name extends Resolution['outcome']> = Extract<Resolution, { outcome: Name }>;

/** Longest quote of the caller's version text. The result repeats the input in full. */
const QUOTE_LENGTH = 80;

/**
 * Names a cycle on its own: `Node.js 20 (LTS)`. Many labels of models already name the product, and
 * others begin with the words its label ends with: `Apple macOS` and `macOS 14 (Sonoma)`.
 */
export function nameCycle(product: Product, cycle: Cycle): string {
  const own = new Set(words(cycle.label));
  if (product.hasModels && words(product.label).some((word) => own.has(word))) return cycle.label;
  const labelWords = product.label.split(' ');
  const cycleWords = cycle.label.split(' ');
  const start = labelWords.findIndex((_, i) => {
    const ending = labelWords.slice(i);
    return ending.every((word, j) => word === cycleWords[j]);
  });
  return [...(start < 0 ? labelWords : labelWords.slice(0, start)), ...cycleWords].join(' ');
}

/**
 * Says what to do next. `input` is the caller's product text, `shown` how many cycles the result lists
 * as candidates, and `takesVersion` whether the calling tool has a version to send along.
 */
export function explainOutcome(
  resolution: OpenResolution,
  {
    checkedOn,
    input,
    shown,
    takesVersion,
  }: { checkedOn: string; input: string; shown: number; takesVersion: boolean },
): string {
  switch (resolution.outcome) {
    case 'ambiguous_cycle':
      return explainAmbiguousCycle(resolution, checkedOn, shown);
    case 'version_needed':
      return explainVersionNeeded(resolution, checkedOn, shown);
    case 'cycle_not_found':
      return explainCycleNotFound(resolution);
    case 'ambiguous_product':
      return explainAmbiguousProduct(resolution);
    case 'product_not_found':
      return explainProductNotFound(resolution, input, takesVersion);
    default:
      return resolution satisfies never;
  }
}

/** Says why an entry adds nothing to a list. It names products itself, since none are returned. */
export function explainUnresolved(
  resolution: Outcome<'ambiguous_product' | 'cycle_not_found' | 'product_not_found'>,
): string {
  if (resolution.outcome === 'ambiguous_product') {
    const { candidates, version } = resolution;
    return `Several products use this name, and none has a release matching "${quote(version)}". They are ${candidates.map(({ product }) => nameProduct(product)).join(', ')}. Send one of those names for all its releases.`;
  }
  if (resolution.outcome === 'cycle_not_found') {
    const { elsewhere, product, version } = resolution;
    return elsewhere
      ? `${namesOther(elsewhere, product)} If it is one, start the entry with "${elsewhere.name}".`
      : `${product.label} has no ${cycleNoun(product)} matching "${quote(version)}". Send "${product.name}" for all of them, or call lifecycle_check_versions for the nearest.`;
  }
  const closest = resolution.closest.map(nameProduct).join(', ');
  return closest
    ? `No product in the catalog matched. Closest: ${closest}. Send that name if it is what you meant, or search with lifecycle_search_products.`
    : 'No product in the catalog matched. Search with lifecycle_search_products.';
}

function explainAmbiguousCycle(
  { cycles, product }: Outcome<'ambiguous_cycle'>,
  checkedOn: string,
  shown: number,
): string {
  const [first] = cycles;
  if (first && cycles.length === 1) {
    return `The words fit only ${nameCycle(product, first)}, but do not fully name it. If that is what this is, send version "${first.name}".`;
  }
  const noun = cycleNoun(product);
  const supported = cycles.filter((cycle) => hasStandardSupport(product, cycle, checkedOn)).length;
  const isSplit = supported > 0 && supported < cycles.length;
  const answer = isSplit
    ? `The answer depends on the ${noun}: ${supported} of ${cycles.length} still have standard support. ${askForVersion(product)}`
    : `${cycles.length === 2 ? 'Both' : `All ${cycles.length}`} ${noun}s these words can mean ${supported > 0 ? 'still have' : 'have lost'} standard support. For exact dates: ${lowerFirst(askForVersion(product))}`;
  return cycles.length > shown
    ? `${answer} ${shown} of ${cycles.length} are listed. lifecycle_get_product with product "${product.name}", include_ended true, and limit 500 lists every ${noun}.`
    : answer;
}

function explainVersionNeeded(
  { product }: Outcome<'version_needed'>,
  checkedOn: string,
  shown: number,
): string {
  const noun = cycleNoun(product);
  const supported = listSupported(product, checkedOn).length;
  if (supported === 0) {
    return `${askForVersion(product)} No ${noun} of ${product.label} has standard support.`;
  }
  const listed = `candidates lists the ${noun}s with standard support.`;
  return supported > shown
    ? `${askForVersion(product)} ${listed} ${shown} of ${supported} are shown. lifecycle_get_product with product "${product.name}" and limit 500 lists the rest.`
    : `${askForVersion(product)} ${listed}`;
}

function explainCycleNotFound({
  elsewhere,
  nearest,
  product,
  version,
}: Outcome<'cycle_not_found'>): string {
  if (elsewhere) {
    return `${namesOther(elsewhere, product)} If it is one, send product "${elsewhere.name}". Otherwise, ${lowerFirst(askForVersion(product))}`;
  }
  const noun = cycleNoun(product);
  return `${product.label} has no ${noun} matching "${quote(version)}". ${nearest.length > 0 ? `candidates holds the nearest ${noun}s. ` : ''}lifecycle_get_product with product "${product.name}", include_ended true, and limit 500 lists all of them.`;
}

function explainAmbiguousProduct({ candidates }: Outcome<'ambiguous_product'>): string {
  const isJava = candidates.every(({ product }) => product.tags.includes(JAVA_TAG));
  return `Several products use this name. Pick from product_candidates and send its product value.${isJava ? ' Or call lifecycle_check_versions with the whole output of java -version as version: its second line names the vendor.' : ''}`;
}

function explainProductNotFound(
  { closest, host }: Outcome<'product_not_found'>,
  input: string,
  takesVersion: boolean,
): string {
  const withVersion = takesVersion ? ' with the version' : '';
  const [first, ...others] = closest;
  const labels = closest.map(({ label }) => label).join(', ');
  const suggestion = !first
    ? ''
    : others.length > 0
      ? ` Closest: ${labels}. If one of those is what this is, send its product value${withVersion}.`
      : ` Closest: ${labels}. If that is what this is, send product "${first.name}"${withVersion}.`;
  // A scanner's identifier is never a computer, and an inventory can hold hundreds of them.
  const isIdentifier = isCpe(input.trim()) || isPurl(input.trim());
  const advice = isIdentifier
    ? ' Search for the software by name with lifecycle_search_products.'
    : host
      ? ` The text also names ${host.cycle ? nameCycle(host.product, host.cycle) : host.product.label}, which is in the catalog. Check that as its own item${host.cycle ? '' : ' with its version'}.`
      : ' For a computer, send its operating system, not its model. For anything else, search with lifecycle_search_products.';
  return `No product in the catalog matched, so its support is unknown.${suggestion}${advice}`;
}

/** A product with the name to send for it: `Node.js ("nodejs")`. */
function nameProduct({ label, name }: Product): string {
  return `${label} ("${name}")`;
}

/** The text can settle it (`linux` with `Debian 12`) or only hint at it (`Windows` with `2019 laptop`). */
function namesOther(other: Product, product: Product): string {
  return `The text reads like a ${cycleNoun(other)} of ${other.label}, not ${product.label}.`;
}

/** What the cycles of a product are called. */
function cycleNoun({ hasModels }: Product): 'model' | 'release' {
  return hasModels ? 'model' : 'release';
}

function askForVersion(product: Product): string {
  const isExplained = product.versionCommand !== null || findVersionHint(product) !== null;
  return `Send the ${product.hasModels ? 'exact model' : 'installed version'} as version.${isExplained ? ' The products list says where to read it.' : ''}`;
}

function quote(text: string): string {
  return text.length > QUOTE_LENGTH ? `${text.slice(0, QUOTE_LENGTH)}…` : text;
}

function lowerFirst(text: string): string {
  return text.charAt(0).toLowerCase() + text.slice(1);
}
