/**
 * @fileoverview The next step for every input without a single answer. Each text names the field to
 * send or the tool to call, so the caller never has to guess what a miss means.
 * @module mcp-server/tools/shared/guidance
 */

import { findVersionHint } from '@/services/lifecycle/product-notes.js';
import {
  hasStandardSupport,
  isLongTerm,
  listSupported,
} from '@/services/lifecycle/support-status.js';
import { isIdentifier } from '@/services/resolver/identifiers.js';
import { baseLabel, words } from '@/services/resolver/normalize.js';
import { JAVA_TAG, WINDOWS_FAMILY } from '@/services/resolver/resolver-tables.js';
import type {
  HardwareIdentifier,
  Resolution,
  SeparateLifecycle,
  VendorHint,
} from '@/services/resolver/resolver-types.js';
import type { Cycle, Product } from '@/services/snapshot/snapshot-types.js';
import type { AbsentCatalogEntry } from './maker-pages.js';

/** A resolution that found no single cycle. */
export type OpenResolution = Exclude<Resolution, { outcome: 'matched' }>;
type Outcome<Name extends Resolution['outcome']> = Extract<Resolution, { outcome: Name }>;

const UNLISTED_SERVICE =
  "The text names a managed service, and the catalog has no dates for this software there. The provider sets them, and they can differ from the project's own, so check the provider's page.";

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
    absent,
    checkedOn,
    input,
    shown,
    takesVersion,
  }: {
    absent?: AbsentCatalogEntry | undefined;
    checkedOn: string;
    input: string;
    shown: number;
    takesVersion: boolean;
  },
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
      return explainProductNotFound(resolution, input, takesVersion, absent);
    default:
      return resolution satisfies never;
  }
}

/** Says why an entry adds nothing to a list. It names products itself, since none are returned. */
export function explainUnresolved(
  resolution: Outcome<'ambiguous_product' | 'cycle_not_found' | 'product_not_found'>,
  absent?: AbsentCatalogEntry,
): string {
  if (resolution.outcome === 'ambiguous_product') {
    const { candidates, version } = resolution;
    return `Several products use this name, and none has a release matching "${quote(version)}". They are ${candidates.map(({ product }) => nameProduct(product)).join(', ')}. Send one of those names for all its releases.`;
  }
  if (resolution.outcome === 'cycle_not_found') {
    const { elsewhere, hardwareId, product, version } = resolution;
    if (resolution.unreadableRequirement) return explainRequirement(product);
    if (resolution.unmatchedVersions)
      return explainMissingVersions(product, resolution.unmatchedVersions);
    if (hardwareId) return explainHardwareId(hardwareId);
    return elsewhere
      ? `${namesOther(elsewhere, product)} If it is one, start the entry with "${elsewhere.name}".`
      : `${product.label} has no ${cycleNoun(product)} matching "${quote(version)}". Send "${product.name}" for all of them, or call lifecycle_check_versions for the nearest.`;
  }
  if (resolution.isUnlistedService) return UNLISTED_SERVICE;
  if (resolution.vendor) return explainVendor(resolution.vendor);
  if (resolution.hardwareId) return explainHardwareId(resolution.hardwareId);
  if (resolution.separateLifecycle) {
    return explainSeparateLifecycle(
      resolution.separateLifecycle,
      `Send ${resolution.separateLifecycle.follows} instead.`,
    );
  }
  if (absent) return `${absent.description} ${absent.url}`;
  const closest = resolution.closest.map(nameProduct).join(', ');
  return closest
    ? `No product in the catalog matched. Closest: ${closest}. Send that name if it is what you meant, or search with lifecycle_search_products.`
    : 'No product in the catalog matched. Search with lifecycle_search_products.';
}

function explainAmbiguousCycle(
  { cycles, isRange, product }: Outcome<'ambiguous_cycle'>,
  checkedOn: string,
  shown: number,
): string {
  const [first] = cycles;
  if (first && cycles.length === 1) {
    return `The words fit only ${nameCycle(product, first)}, but do not match its name exactly. If that is what this is, send version "${first.name}".`;
  }
  const noun = cycleNoun(product);
  const { supported = [], ended = [] } = Object.groupBy(cycles, (cycle) =>
    hasStandardSupport(product, cycle, checkedOn) ? 'supported' : 'ended',
  );
  const isSplit = supported.length > 0 && ended.length > 0;
  const next = haveOneBuild(product, cycles) ? askForLine(cycles) : askForVersion(product);
  const answer = isSplit
    ? `${explainSplit(noun, supported, ended, checkedOn)} ${next}`
    : `${cycles.length === 2 ? 'Both' : `All ${cycles.length}`} ${noun}s these words can mean ${supported.length > 0 ? 'still have' : 'have lost'} standard support. For exact dates: ${lowerFirst(next)}`;
  const intro = isRange ? 'A range or a list is not an installed version. ' : '';
  return cycles.length > shown
    ? `${intro}${answer} ${shown} of ${cycles.length} are listed. lifecycle_get_product with product "${product.name}", include_ended true, and limit 500 lists every ${noun}.`
    : `${intro}${answer}`;
}

/** Most releases named one by one when they stand apart from the rest. */
const MAX_NAMED = 3;

/**
 * Says how support divides the releases. When a few stand apart it names them, so that `Windows 10` is
 * answered with "no, unless it is LTSC" and not with a question.
 */
function explainSplit(
  noun: string,
  supported: readonly Cycle[],
  ended: readonly Cycle[],
  checkedOn: string,
): string {
  const isRare = (few: readonly Cycle[], many: readonly Cycle[]) =>
    few.length <= MAX_NAMED && few.length < many.length;
  const list = (few: readonly Cycle[]) =>
    `${few.map(({ label }) => label).join(', ')} ${few.length === 1 ? 'has' : 'have'}`;
  if (isRare(ended, supported)) {
    return `Of these ${noun}s, only ${list(ended)} lost standard support. The other ${supported.length} still have it.`;
  }
  if (!isRare(supported, ended)) {
    return `The answer depends on the ${noun}: ${supported.length} of ${supported.length + ended.length} still ${supported.length === 1 ? 'has' : 'have'} standard support.`;
  }
  const isLts = (cycle: Cycle) => isLongTerm(cycle, checkedOn);
  const track =
    supported.length > 1 && supported.every(isLts) && !ended.every(isLts)
      ? ` All ${supported.length} are long-term releases (LTS or LTSC).`
      : '';
  return `Of these ${noun}s, only ${list(supported)} standard support.${track} The other ${ended.length} have lost it.`;
}

function explainVersionNeeded(
  { product, host }: Outcome<'version_needed'>,
  checkedOn: string,
  shown: number,
): string {
  const noun = cycleNoun(product);
  const supported = listSupported(product, checkedOn).length;
  const request =
    product.category === 'device' && host?.cycle
      ? `${askForVersion(product)} Check the installed system separately with product "${host.product.name}" and version "${host.cycle.name}".`
      : askForVersion(product);
  if (supported === 0) {
    return `${request} No ${noun} of ${product.label} has standard support.`;
  }
  const listed = `candidates lists the ${noun}s with standard support.`;
  return supported > shown
    ? `${request} ${listed} ${shown} of ${supported} are shown. lifecycle_get_product with product "${product.name}" and limit 500 lists the rest.`
    : `${request} ${listed}`;
}

function explainMissingVersions(product: Product, versions: readonly string[]): string {
  return `Support is unknown for the full list. The catalog could not match ${versions.join(', ')} for ${product.label}. Check each version separately with lifecycle_check_versions.`;
}

/** Shared recovery for unrecognized or malformed comparisons in an inventory or product filter. */
export function explainRequirement(product: Product): string {
  return `Could not read this requirement for ${product.label}. Send the installed version alone as version to lifecycle_check_versions with product "${product.name}".`;
}

function explainCycleNotFound({
  elsewhere,
  unreadableRequirement,
  hardwareId,
  nearest,
  product,
  unmatchedVersions,
  version,
}: Outcome<'cycle_not_found'>): string {
  if (unreadableRequirement) return explainRequirement(product);
  if (unmatchedVersions) return explainMissingVersions(product, unmatchedVersions);
  if (hardwareId) return explainHardwareId(hardwareId);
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

function explainVendor({ tag, count }: VendorHint): string {
  return `This vendor covers ${count} products. Use tag "${tag}" with lifecycle_search_products or lifecycle_list_expiring, or send a specific product name.`;
}

function explainProductNotFound(
  {
    closest,
    hardwareId,
    host,
    isUnlistedService,
    separateLifecycle,
    vendor,
  }: Outcome<'product_not_found'>,
  input: string,
  takesVersion: boolean,
  absent: AbsentCatalogEntry | undefined,
): string {
  // The project's own dates are the wrong answer here, so the closest product is not one to send.
  if (isUnlistedService) return `${UNLISTED_SERVICE} Its support is unknown here.`;
  const hostNote = host
    ? ` The text also names ${host.cycle ? nameCycle(host.product, host.cycle) : host.product.label}, which is in the catalog. Check that as its own item${host.cycle ? '' : ' with its version'}.`
    : '';
  if (hardwareId) return `${explainHardwareId(hardwareId)}${hostNote}`;
  if (vendor) return `${explainVendor(vendor)}${hostNote}`;
  if (separateLifecycle) {
    const nextStep = takesVersion
      ? `Check ${separateLifecycle.follows} with its version instead.`
      : `Check ${separateLifecycle.follows} instead.`;
    return `${explainSeparateLifecycle(separateLifecycle, nextStep)}${hostNote}`;
  }
  if (absent) return `${absent.description} ${absent.url}${hostNote}`;
  const withVersion = takesVersion ? ' with the version' : '';
  const [first, ...others] = closest;
  const labels = closest.map(({ label }) => label).join(', ');
  const suggestion = !first
    ? ''
    : others.length > 0
      ? ` Closest: ${labels}. If one of those is what this is, send its product value${withVersion}.`
      : ` Closest: ${labels}. If that is what this is, send product "${first.name}"${withVersion}.`;
  // A scanner's identifier is never a computer, and an inventory can hold hundreds of them.
  const advice = isIdentifier(input.trim())
    ? " Search for the software by name with lifecycle_search_products. A package with version numbers of its own does not follow that product's dates."
    : hostNote ||
      ' For a computer, send its operating system, not its model. For anything else, search with lifecycle_search_products.';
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

/**
 * Whether an installation of each release reports the same version number. The editions of Windows do
 * too, and the products list says where to read one.
 */
function haveOneBuild(product: Product, cycles: readonly Cycle[]): boolean {
  const builds = cycles.map(({ keys, latest }) =>
    keys.numbers && latest ? `${keys.numbers.join('.')} ${latest.name}` : null,
  );
  return !WINDOWS_FAMILY.has(product.name) && !builds.includes(null) && new Set(builds).size === 1;
}

function askForLine(cycles: readonly Cycle[]): string {
  const names = cycles.map(({ label }) => `"${baseLabel(label)}"`);
  return `The version number is the same for each, so send the name with it as version: ${names.join(' or ')}.`;
}

function explainHardwareId({ family, token }: HardwareIdentifier): string {
  const quoted = `"${quote(token)}"`;
  switch (family) {
    case 'iphone':
    case 'ipad':
      return `${quoted} is an Apple hardware identifier, which the catalog does not map to a model. Send the model name from Settings, General, About.`;
    case 'watch':
      return `${quoted} is an Apple hardware identifier, which the catalog does not map to a model. Send the model name (On the iPhone's Watch app: General, About).`;
    case 'mac':
      return `${quoted} is an Apple Mac hardware identifier. Computers are checked by operating system, not hardware model, so send the macOS version from Apple menu, About This Mac.`;
    case 'appletv':
      return `${quoted} is an Apple hardware identifier, and Apple TV hardware is not tracked by device model. Check its tvOS version with product "tvos".`;
    case 'realitydevice':
      return `${quoted} is an Apple hardware identifier, and Apple Vision Pro hardware is not tracked by device model. Check its visionOS version with product "visionos".`;
    case 'ipod':
    case 'audioaccessory':
      return `${quoted} is an Apple hardware identifier, and this device is not tracked by device model in the catalog.`;
    default:
      return family satisfies never;
  }
}

function explainSeparateLifecycle({ follows }: SeparateLifecycle, nextStep: string): string {
  return `This component's support follows ${follows}, not the product named in the text. ${nextStep}`;
}

function quote(text: string): string {
  return text.length > QUOTE_LENGTH ? `${text.slice(0, QUOTE_LENGTH)}…` : text;
}

function lowerFirst(text: string): string {
  return text.charAt(0).toLowerCase() + text.slice(1);
}
