/**
 * @fileoverview Output shapes shared by the tools, with the functions that fill them from the catalog:
 * a reference to a cycle, a support phase, the newest patch, and the facts of a product.
 * @module mcp-server/tools/shared/cycle-schemas
 */

import { z } from '@cyanheads/mcp-ts-core';
import { findVersionHint } from '@/services/lifecycle/product-notes.js';
import {
  type CycleSupport,
  DATE_STATUSES,
  isLongTerm,
  PHASE_STATES,
  PHASES,
  type PhaseSupport,
  readSupport,
  STATUSES,
} from '@/services/lifecycle/support-status.js';
import type { CycleHit, Resolution } from '@/services/resolver/resolver-types.js';
import type { Cycle, Product } from '@/services/snapshot/snapshot-types.js';

/** What each status means, for the fields that carry one. */
export const STATUS_MEANING =
  'supported: standard support is on, and so is active support where the product has that phase. maintenance: active support is over and security fixes still ship. extended_only: standard support is over and what remains usually has to be bought. ended: no support left.';

/** The status of a cycle. */
export const statusSchema = z.enum(STATUSES).describe(STATUS_MEANING);

/** A pointer to a cycle, with enough to decide without another call. */
export const CycleRefSchema = z
  .object({
    name: z.string().describe('Cycle name. Pass it back as version.'),
    label: z.string().describe('Name as endoflife.date displays it.'),
    status: statusSchema,
    standard_until: z
      .string()
      .nullable()
      .describe('Last day of standard support, YYYY-MM-DD. Null when no date is published.'),
    standard_until_is_earliest: z
      .literal(true)
      .optional()
      .describe('Present when standard_until is a lower bound, not a scheduled end.'),
  })
  .describe('A release cycle, or a model of a device or AI product.');
export type CycleRef = z.infer<typeof CycleRefSchema>;

/** One support phase on the check date. */
export const SupportPhaseSchema = z
  .object({
    phase: z
      .enum(PHASES)
      .describe(
        'active: features and fixes. standard: free or included security fixes. extended: support beyond that, usually paid.',
      ),
    label: z.string().nullable().describe("The product's own name for the phase."),
    state: z
      .enum(PHASE_STATES)
      .describe(
        'Where the phase stands on checked_on. in_effect: running. upcoming: extended support that takes over when standard support ends. over: its last day has passed. not_offered: the product has this phase, but not for this cycle.',
      ),
    until: z.string().nullable().describe('Last supported day, YYYY-MM-DD.'),
    date_status: z
      .enum(DATE_STATUSES)
      .describe(
        'published: a stated date. earliest: a lower bound. not_published: in effect or upcoming without a date. ended_date_unknown: over without a date. not_applicable: phase not offered.',
      ),
    days_left: z
      .number()
      .nullable()
      .describe('Days from checked_on to until. 0 on the last day, negative after it.'),
  })
  .describe('A support phase.');
export type SupportPhase = z.infer<typeof SupportPhaseSchema>;

/** The newest patch of a cycle. */
export const LatestSchema = z
  .object({
    version: z.string().describe('Newest patch or build of the cycle.'),
    released: z.string().nullable().describe('Its release date, YYYY-MM-DD.'),
    url: z.string().nullable().describe('Release notes or download page.'),
  })
  .describe('Newest patch of the cycle.');
export type Latest = z.infer<typeof LatestSchema>;

/** What identifies a cycle and when it was released. */
export const cycleFields = {
  name: z.string().describe('Cycle name, usable as version.'),
  label: z.string().describe('Name as endoflife.date displays it.'),
  released: z.string().describe('Release date, YYYY-MM-DD.'),
  lts: z.boolean().describe('Whether it is a long-term support release on checked_on.'),
  lts_from: z
    .string()
    .nullable()
    .describe('Date it becomes or became long-term support, when that is after its release.'),
};

/** What to know about a product to read its dates and find an installed version. */
export const productFields = {
  name: z.string().describe('Product name. Pass it as product.'),
  label: z.string().describe('Name as endoflife.date displays it.'),
  category: z.string().describe('Catalog category.'),
  product_url: z.string().describe('endoflife.date page. Link it as the source.'),
  release_policy_url: z.string().nullable().describe("The vendor's own policy, the authority."),
  version_command: z.string().nullable().describe('Command that prints the installed version.'),
  find_version: z.string().nullable().describe('Where to read the version or model by hand.'),
};
export type ProductFacts = z.infer<z.ZodObject<typeof productFields>>;

/** A product the input may have meant. */
export const ProductCandidateSchema = z
  .object({
    product: z.string().describe('Product name. Pass it as product.'),
    label: z.string().describe('Name as endoflife.date displays it.'),
    cycle: CycleRefSchema.optional().describe('The cycle the version means there.'),
    candidate_count: z
      .number()
      .optional()
      .describe('How many cycles the version fits there, when it is more than one.'),
  })
  .describe('A product the input may have meant.');
export type ProductCandidate = z.infer<typeof ProductCandidateSchema>;

/** Points to a cycle, with its status on the check date. */
export function toCycleRef(product: Product, cycle: Cycle, checkedOn: string): CycleRef {
  return cycleRefFromSupport(cycle, readSupport(product, cycle, checkedOn));
}

/** Reuses the support read for a related system's extended phase. */
export function cycleRefFromSupport(cycle: Cycle, { standard, status }: CycleSupport): CycleRef {
  return {
    name: cycle.name,
    label: cycle.label,
    status,
    standard_until: standard.until,
    ...(standard.dateStatus === 'earliest' && { standard_until_is_earliest: true as const }),
  };
}

/** Lists the phases of a cycle. */
export function toSupportPhases({ phases }: CycleSupport): SupportPhase[] {
  return phases.map(toSupportPhase);
}

/** An extension offered for this release, including one that has already ended. */
export function toExtension({ phases }: CycleSupport): SupportPhase | undefined {
  const extension = phases.find(
    ({ phase, state }) => phase === 'extended' && state !== 'not_offered',
  );
  return extension && toSupportPhase(extension);
}

function toSupportPhase({
  dateStatus,
  daysLeft,
  label,
  phase,
  state,
  until,
}: PhaseSupport): SupportPhase {
  return {
    phase,
    label,
    state,
    until,
    date_status: dateStatus,
    days_left: daysLeft,
  };
}

/** The newest patch, or null when the source records none. */
export function toLatest({ latest }: Cycle): Latest | null {
  return latest && { version: latest.name, released: latest.date, url: latest.link };
}

/** Fills {@link cycleFields}. */
export function toCycleFields(cycle: Cycle, checkedOn: string) {
  return {
    name: cycle.name,
    label: cycle.label,
    released: cycle.releaseDate,
    lts: isLongTerm(cycle, checkedOn),
    lts_from: cycle.ltsFrom,
  };
}

/** Fills {@link productFields}. */
export function toProductFacts(product: Product): ProductFacts {
  return {
    name: product.name,
    label: product.label,
    category: product.category,
    product_url: product.links.html,
    release_policy_url: product.links.releasePolicy,
    version_command: product.versionCommand,
    find_version: findVersionHint(product),
  };
}

/** The products an input may have meant instead: every one it names, or the closest ones. */
export function toProductCandidates(resolution: Resolution, checkedOn: string): ProductCandidate[] {
  switch (resolution.outcome) {
    case 'ambiguous_product':
      return resolution.candidates.map(({ hit, product }) => ({
        product: product.name,
        label: product.label,
        ...describeHit(product, hit, checkedOn),
      }));
    case 'product_not_found':
      return resolution.closest.map(toBareCandidate);
    case 'cycle_not_found':
      return resolution.elsewhere ? [toBareCandidate(resolution.elsewhere)] : [];
    default:
      return [];
  }
}

function toBareCandidate({ label, name }: Product): ProductCandidate {
  return { product: name, label };
}

function describeHit(
  product: Product,
  hit: CycleHit,
  checkedOn: string,
): Pick<ProductCandidate, 'candidate_count' | 'cycle'> {
  if (hit.kind === 'matched') return { cycle: toCycleRef(product, hit.cycle, checkedOn) };
  return hit.kind === 'ambiguous' ? { candidate_count: hit.cycles.length } : {};
}
